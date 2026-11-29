import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  getAdminSessionFromCookie,
  getClubAccountFromCookie,
  resolveServerHmacSecret,
  setAdminSessionCookie,
  setClubAccountSessionCookie,
} from "@/lib/auth/session";
import {
  assertTrustedMutationOrigin,
  buildSafeErrorResponse,
  getHashedRequestClientKey,
} from "@/lib/security/http";
import { checkServerRateLimit } from "@/lib/security/rate-limit";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

interface StoredPasskeyRecord {
  credentialId: string;
  targetType: "player" | "admin";
  accountId: string;
  pseudo: string;
  firstName: string;
  schoolYear: string;
  algorithm: number;
  publicKeySpkiB64: string;
  createdAt: string;
}

const memoryPasskeys = new Map<string, StoredPasskeyRecord>();

function isSupabaseConfigured(): boolean {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (url === undefined || anon === undefined || service === undefined) {
    return false;
  }
  if (
    url.length < 16 ||
    anon.length < 20 ||
    service.length < 20 ||
    url.includes("your-project-ref")
  ) {
    return false;
  }
  return true;
}

function createChallengeToken(challengeB64: string): string {
  const secret = resolveServerHmacSecret();
  const expiresAt = Math.floor(Date.now() / 1000) + 300;
  const payload = JSON.stringify({ c: challengeB64, exp: expiresAt });
  const payloadB64 = Buffer.from(payload, "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", secret)
    .update(payloadB64)
    .digest("base64url");
  return `${payloadB64}.${sig}`;
}

function verifyChallengeToken(
  token: string,
  expectedChallengeB64: string,
): boolean {
  const parts = token.split(".");
  if (parts.length !== 2) {
    return false;
  }
  const payloadB64 = parts[0];
  const sig = parts[1];
  if (payloadB64 === undefined || sig === undefined) {
    return false;
  }
  const secret = resolveServerHmacSecret();
  const expectedSig = crypto
    .createHmac("sha256", secret)
    .update(payloadB64)
    .digest("base64url");
  const bufA = Buffer.from(sig, "utf8");
  const bufB = Buffer.from(expectedSig, "utf8");
  if (bufA.byteLength !== bufB.byteLength) {
    return false;
  }
  if (!crypto.timingSafeEqual(bufA, bufB)) {
    return false;
  }
  try {
    const parsed = JSON.parse(
      Buffer.from(payloadB64, "base64url").toString("utf8"),
    ) as { c?: string; exp?: number };
    const nowSec = Math.floor(Date.now() / 1000);
    if (typeof parsed.exp !== "number" || parsed.exp < nowSec) {
      return false;
    }
    return parsed.c === expectedChallengeB64;
  } catch {
    return false;
  }
}

async function savePasskeyRecord(record: StoredPasskeyRecord): Promise<void> {
  memoryPasskeys.set(record.credentialId, record);
  if (!isSupabaseConfigured()) {
    return;
  }
  try {
    const adminClient = createSupabaseAdminClient();
    const packedHash = `webauthn$${record.algorithm}$${record.publicKeySpkiB64}$${record.accountId}$${record.schoolYear}`;
    await adminClient.from("club_accounts").upsert(
      {
        id: `pk-${record.credentialId.slice(0, 72)}`,
        pseudo: record.pseudo,
        normalized_pseudo: `passkey:${record.credentialId}`,
        first_name: record.firstName,
        password_hash: packedHash,
        school_year: record.targetType,
        created_at: record.createdAt,
      },
      { onConflict: "normalized_pseudo" },
    );
  } catch (err) {
    console.error("[passkey] Erreur sauvegarde Supabase:", err);
  }
}

async function findPasskeyRecord(
  credentialId: string,
): Promise<StoredPasskeyRecord | null> {
  if (isSupabaseConfigured()) {
    try {
      const adminClient = createSupabaseAdminClient();
      const { data, error } = await adminClient
        .from("club_accounts")
        .select(
          "id, pseudo, normalized_pseudo, first_name, password_hash, school_year, created_at",
        )
        .eq("normalized_pseudo", `passkey:${credentialId}`)
        .maybeSingle();

      if (error === null && data !== null) {
        const row = data as {
          pseudo: string;
          first_name: string;
          password_hash: string;
          school_year: string;
          created_at: string;
        };
        const parts = row.password_hash.split("$");
        if (parts[0] === "webauthn" && parts.length >= 5) {
          const alg = Number.parseInt(parts[1] ?? "-7", 10);
          const spki = parts[2] ?? "";
          const accountId = parts[3] ?? `acc-${row.pseudo}`;
          const schoolYear = parts[4] ?? "2026-2027";
          let targetType: "player" | "admin" = "player";
          if (row.school_year === "admin") {
            targetType = "admin";
          }
          return {
            credentialId,
            targetType,
            accountId,
            pseudo: row.pseudo,
            firstName: row.first_name,
            schoolYear,
            algorithm: alg,
            publicKeySpkiB64: spki,
            createdAt: row.created_at,
          };
        }
      }
    } catch {
      // Fallback memoire
    }
  }
  return memoryPasskeys.get(credentialId) ?? null;
}

const passkeyPostSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("challenge"),
    targetType: z.enum(["player", "admin"]).optional(),
  }),
  z.object({
    action: z.literal("register"),
    targetType: z.enum(["player", "admin"]),
    credentialId: z.string().min(8).max(512),
    publicKeySpkiB64: z.string().min(20).max(4096),
    algorithm: z.number().int(),
    challengeToken: z.string().min(20).max(1024),
    clientDataJSONB64: z.string().min(20).max(4096),
  }),
  z.object({
    action: z.literal("authenticate"),
    credentialId: z.string().min(8).max(512),
    challengeToken: z.string().min(20).max(1024),
    clientDataJSONB64: z.string().min(20).max(4096),
    authenticatorDataB64: z.string().min(20).max(4096),
    signatureB64: z.string().min(20).max(4096),
  }),
]);

/**
 * Route API WebAuthn / Passkeys (Face ID / Touch ID / Empreinte digitale) :
 * - Enregistrement d'une cle biometrique pour le compte joueur ou le poste Admin
 * - Connexion en 1 seconde par verification cryptographique ECDSA P-256 / RS256 (`node:crypto`).
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    assertTrustedMutationOrigin(request);

    const rateDecision = await checkServerRateLimit({
      bucketKey: getHashedRequestClientKey(request, "passkey-auth"),
      maxAttempts: 20,
      windowSeconds: 300,
      blockSeconds: 300,
    });
    if (!rateDecision.allowed) {
      return NextResponse.json(
        { error: "Trop de tentatives. Patientez quelques instants." },
        { status: 429 },
      );
    }

    const rawBody: unknown = await request.json();
    const parsed = passkeyPostSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Requête biométrique Face ID invalide." },
        { status: 400 },
      );
    }

    const data = parsed.data;

    if (data.action === "challenge") {
      const challengeB64 = crypto.randomBytes(32).toString("base64url");
      const challengeToken = createChallengeToken(challengeB64);

      const clubSession = await getClubAccountFromCookie();
      const adminSession = await getAdminSessionFromCookie();

      let userDisplay = "Joueur Coinch'Eirb";
      let userName = "joueur-coincheirb";
      if (data.targetType === "admin" && adminSession !== null) {
        userDisplay = adminSession.displayName;
        userName = "admin-bureau-coincheirb";
      } else if (clubSession !== null) {
        userDisplay = `${clubSession.firstName} (@${clubSession.pseudo})`;
        userName = clubSession.pseudo;
      }

      return NextResponse.json(
        {
          challengeB64,
          challengeToken,
          userName,
          userDisplay,
        },
        { status: 200 },
      );
    }

    if (data.action === "register") {
      // Verification du clientDataJSON WebAuthn
      const clientDataRaw = Buffer.from(
        data.clientDataJSONB64,
        "base64url",
      ).toString("utf8");
      const clientData = JSON.parse(clientDataRaw) as {
        type?: string;
        challenge?: string;
      };
      if (
        clientData.type !== "webauthn.create" ||
        typeof clientData.challenge !== "string" ||
        !verifyChallengeToken(data.challengeToken, clientData.challenge)
      ) {
        return NextResponse.json(
          { error: "Challenge Face ID expiré ou invalide." },
          { status: 400 },
        );
      }

      if (data.targetType === "admin") {
        const adminSession = await getAdminSessionFromCookie();
        if (adminSession === null) {
          return NextResponse.json(
            {
              error:
                "Connectez-vous d'abord au poste Admin avant d'activer Face ID.",
            },
            { status: 401 },
          );
        }

        const record: StoredPasskeyRecord = {
          credentialId: data.credentialId,
          targetType: "admin",
          accountId: adminSession.adminId,
          pseudo: "bureau-coincheirb",
          firstName: adminSession.displayName,
          schoolYear: "2026-2027",
          algorithm: data.algorithm,
          publicKeySpkiB64: data.publicKeySpkiB64,
          createdAt: new Date().toISOString(),
        };
        await savePasskeyRecord(record);

        return NextResponse.json(
          {
            ok: true,
            targetType: "admin",
            credentialId: record.credentialId,
            label: adminSession.displayName,
          },
          { status: 201 },
        );
      }

      const clubSession = await getClubAccountFromCookie();
      if (clubSession === null) {
        return NextResponse.json(
          {
            error:
              "Connectez-vous d'abord à votre compte avant d'activer Face ID.",
          },
          { status: 401 },
        );
      }

      const record: StoredPasskeyRecord = {
        credentialId: data.credentialId,
        targetType: "player",
        accountId: clubSession.accountId,
        pseudo: clubSession.pseudo,
        firstName: clubSession.firstName,
        schoolYear: clubSession.schoolYear,
        algorithm: data.algorithm,
        publicKeySpkiB64: data.publicKeySpkiB64,
        createdAt: new Date().toISOString(),
      };
      await savePasskeyRecord(record);

      return NextResponse.json(
        {
          ok: true,
          targetType: "player",
          credentialId: record.credentialId,
          label: clubSession.pseudo,
        },
        { status: 201 },
      );
    }

    // action === "authenticate"
    const clientDataBuf = Buffer.from(data.clientDataJSONB64, "base64url");
    const clientData = JSON.parse(clientDataBuf.toString("utf8")) as {
      type?: string;
      challenge?: string;
    };

    if (
      clientData.type !== "webauthn.get" ||
      typeof clientData.challenge !== "string" ||
      !verifyChallengeToken(data.challengeToken, clientData.challenge)
    ) {
      return NextResponse.json(
        { error: "Challenge Face ID expiré ou invalide." },
        { status: 400 },
      );
    }

    const stored = await findPasskeyRecord(data.credentialId);
    if (stored === null) {
      return NextResponse.json(
        {
          error:
            "Aucune clé Face ID trouvée pour cet appareil. Connectez-vous une fois avec votre mot de passe puis activez Face ID.",
        },
        { status: 404 },
      );
    }

    const authDataBuf = Buffer.from(data.authenticatorDataB64, "base64url");
    const sigBuf = Buffer.from(data.signatureB64, "base64url");

    // Bit UP (User Present) dans authenticatorData[32]
    const flagsByte = authDataBuf[32] ?? 0;
    if ((flagsByte & 0x01) === 0) {
      return NextResponse.json(
        { error: "Présence utilisateur non confirmée par Face ID." },
        { status: 401 },
      );
    }

    const clientDataHash = crypto
      .createHash("sha256")
      .update(clientDataBuf)
      .digest();
    const signedPayload = Buffer.concat([authDataBuf, clientDataHash]);

    const pubKeyDer = Buffer.from(stored.publicKeySpkiB64, "base64url");
    const publicKeyObj = crypto.createPublicKey({
      key: pubKeyDer,
      format: "der",
      type: "spki",
    });

    const verified = crypto.verify(
      "sha256",
      signedPayload,
      {
        key: publicKeyObj,
        dsaEncoding: "der",
      },
      sigBuf,
    );

    if (!verified) {
      return NextResponse.json(
        { error: "Signature biométrique Face ID invalide." },
        { status: 401 },
      );
    }

    if (stored.targetType === "admin") {
      await setAdminSessionCookie({
        adminId: stored.accountId,
        displayName: stored.firstName,
      });
      return NextResponse.json(
        {
          authenticated: true,
          targetType: "admin",
          profile: {
            id: stored.accountId,
            displayName: stored.firstName,
            role: "admin",
            schoolYear: stored.schoolYear,
          },
        },
        { status: 200 },
      );
    }

    await setClubAccountSessionCookie({
      accountId: stored.accountId,
      pseudo: stored.pseudo,
      firstName: stored.firstName,
      schoolYear: stored.schoolYear,
    });

    return NextResponse.json(
      {
        authenticated: true,
        targetType: "player",
        account: {
          id: stored.accountId,
          pseudo: stored.pseudo,
          firstName: stored.firstName,
          schoolYear: stored.schoolYear,
        },
      },
      { status: 200 },
    );
  } catch (error) {
    return buildSafeErrorResponse(error);
  }
}
