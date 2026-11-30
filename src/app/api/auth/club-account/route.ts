import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { hashSecret, verifySecret } from "@/lib/auth/password";
import {
  clearClubAccountSessionCookie,
  getClubAccountFromCookie,
  setClubAccountSessionCookie,
} from "@/lib/auth/session";
import {
  assertTrustedMutationOrigin,
  buildSafeErrorResponse,
  getHashedRequestClientKey,
} from "@/lib/security/http";
import { checkServerRateLimit } from "@/lib/security/rate-limit";
import {
  normalizeComparisonKey,
  sanitizePlainName,
} from "@/lib/security/sanitize";
import {
  findClubAccountResilient,
  loadAllClubAccountsResilient,
  upsertClubAccountResilient,
  type StoredClubAccountRecord,
} from "@/lib/supabase/vault-fallback";

export const dynamic = "force-dynamic";

const clubAuthSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("register"),
    pseudo: z.string().trim().min(2).max(40),
    firstName: z.string().trim().min(2).max(40),
    password: z.string().min(6).max(100),
  }),
  z.object({
    mode: z.literal("login"),
    pseudo: z.string().trim().min(2).max(40),
    password: z.string().min(6).max(100),
  }),
]);

async function listVerifiedPseudos(): Promise<string[]> {
  const allAccounts = await loadAllClubAccountsResilient();
  const out: string[] = [];
  for (const acc of allAccounts) {
    if (
      acc.normalizedPseudo.startsWith("passkey:") ||
      acc.normalizedPseudo.startsWith("sys:")
    ) {
      continue;
    }
    out.push(acc.pseudo);
    out.push(acc.firstName);
  }
  return out;
}

export async function GET(): Promise<NextResponse> {
  const session = await getClubAccountFromCookie();
  const verifiedPseudos = await listVerifiedPseudos();

  if (session === null) {
    return NextResponse.json(
      {
        authenticated: false,
        account: null,
        verifiedPseudos,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  }

  return NextResponse.json(
    {
      authenticated: true,
      account: {
        id: session.accountId,
        pseudo: session.pseudo,
        firstName: session.firstName,
        schoolYear: session.schoolYear,
      },
      verifiedPseudos,
    },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    assertTrustedMutationOrigin(request);

    const rateDecision = await checkServerRateLimit({
      bucketKey: getHashedRequestClientKey(request, "club-account-auth"),
      maxAttempts: 10,
      windowSeconds: 300,
      blockSeconds: 600,
    });
    if (!rateDecision.allowed) {
      return NextResponse.json(
        { error: "Trop de tentatives. Patientez quelques minutes." },
        {
          status: 429,
          headers: { "Retry-After": String(rateDecision.retryAfterSeconds) },
        },
      );
    }

    const rawBody: unknown = await request.json();
    const parsed = clubAuthSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            "Pseudo (min. 2 car.) et mot de passe (min. 6 car.) requis.",
        },
        { status: 400 },
      );
    }

    const data = parsed.data;
    const cleanPseudo = sanitizePlainName(data.pseudo).slice(0, 40);
    const normPseudo = normalizeComparisonKey(cleanPseudo);

    if (normPseudo.length < 2) {
      return NextResponse.json(
        { error: "Pseudo invalide." },
        { status: 400 },
      );
    }

    if (data.mode === "register") {
      const existingRecord = await findClubAccountResilient(normPseudo);
      if (existingRecord !== null) {
        const samePassword = await verifySecret(
          data.password,
          existingRecord.passwordHash,
        );
        if (samePassword) {
          await setClubAccountSessionCookie({
            accountId: existingRecord.id,
            pseudo: existingRecord.pseudo,
            firstName: existingRecord.firstName,
            schoolYear: existingRecord.schoolYear,
          });
          return NextResponse.json(
            {
              authenticated: true,
              account: {
                id: existingRecord.id,
                pseudo: existingRecord.pseudo,
                firstName: existingRecord.firstName,
                schoolYear: existingRecord.schoolYear,
              },
              verifiedPseudos: await listVerifiedPseudos(),
            },
            { status: 200 },
          );
        }
        return NextResponse.json(
          {
            error:
              "Ce pseudo est déjà protégé par un compte. Connectez-vous avec votre mot de passe.",
          },
          { status: 409 },
        );
      }

      const cleanFirst = sanitizePlainName(data.firstName).slice(0, 40);
      if (cleanFirst.length < 2) {
        return NextResponse.json(
          { error: "Prénom requis (min. 2 caractères)." },
          { status: 400 },
        );
      }

      const passwordHash = await hashSecret(data.password);
      const accountId = `acc-${crypto.randomUUID()}`;
      const newRecord: StoredClubAccountRecord = {
        id: accountId,
        pseudo: cleanPseudo,
        normalizedPseudo: normPseudo,
        firstName: cleanFirst,
        passwordHash,
        schoolYear: "2026-2027",
        createdAt: new Date().toISOString(),
      };

      const saveResult = await upsertClubAccountResilient(newRecord);

      await setClubAccountSessionCookie({
        accountId: newRecord.id,
        pseudo: newRecord.pseudo,
        firstName: newRecord.firstName,
        schoolYear: newRecord.schoolYear,
      });

      return NextResponse.json(
        {
          authenticated: true,
          persistedToSupabase: saveResult.persistedToSupabase,
          account: {
            id: newRecord.id,
            pseudo: newRecord.pseudo,
            firstName: newRecord.firstName,
            schoolYear: newRecord.schoolYear,
          },
          verifiedPseudos: await listVerifiedPseudos(),
        },
        { status: 201 },
      );
    }

    // Mode login (si le pseudo n'existe pas encore, creation automatique du compte)
    const existing = await findClubAccountResilient(normPseudo);
    if (existing === null) {
      const passwordHash = await hashSecret(data.password);
      const accountId = `acc-${crypto.randomUUID()}`;
      const autoRecord: StoredClubAccountRecord = {
        id: accountId,
        pseudo: cleanPseudo,
        normalizedPseudo: normPseudo,
        firstName: cleanPseudo,
        passwordHash,
        schoolYear: "2026-2027",
        createdAt: new Date().toISOString(),
      };
      const saveResult = await upsertClubAccountResilient(autoRecord);
      await setClubAccountSessionCookie({
        accountId: autoRecord.id,
        pseudo: autoRecord.pseudo,
        firstName: autoRecord.firstName,
        schoolYear: autoRecord.schoolYear,
      });
      return NextResponse.json(
        {
          authenticated: true,
          persistedToSupabase: saveResult.persistedToSupabase,
          account: {
            id: autoRecord.id,
            pseudo: autoRecord.pseudo,
            firstName: autoRecord.firstName,
            schoolYear: autoRecord.schoolYear,
          },
          verifiedPseudos: await listVerifiedPseudos(),
        },
        { status: 200 },
      );
    }

    const ok = await verifySecret(data.password, existing.passwordHash);
    if (!ok) {
      return NextResponse.json(
        { error: "Pseudo ou mot de passe incorrect." },
        { status: 401 },
      );
    }

    await setClubAccountSessionCookie({
      accountId: existing.id,
      pseudo: existing.pseudo,
      firstName: existing.firstName,
      schoolYear: existing.schoolYear,
    });

    return NextResponse.json(
      {
        authenticated: true,
        account: {
          id: existing.id,
          pseudo: existing.pseudo,
          firstName: existing.firstName,
          schoolYear: existing.schoolYear,
        },
        verifiedPseudos: await listVerifiedPseudos(),
      },
      { status: 200 },
    );
  } catch (error) {
    return buildSafeErrorResponse(error);
  }
}

export async function DELETE(request: NextRequest): Promise<NextResponse> {
  try {
    assertTrustedMutationOrigin(request);
    await clearClubAccountSessionCookie();
    return NextResponse.json({ authenticated: false }, { status: 200 });
  } catch (error) {
    return buildSafeErrorResponse(error);
  }
}
