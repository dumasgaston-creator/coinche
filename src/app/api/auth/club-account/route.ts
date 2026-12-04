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
  deleteClubAccountByIdResilient,
  findClubAccountResilient,
  loadAllClubAccountsResilient,
  upsertClubAccountResilient,
  type StoredClubAccountRecord,
} from "@/lib/supabase/vault-fallback";
import { savePersistedSeasonState } from "@/lib/casual/season-persistence";

export const dynamic = "force-dynamic";

const clubAuthSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("register"),
    pseudo: z.string().trim().min(2).max(40),
    firstName: z.string().trim().min(2).max(40),
    password: z.string().min(6).max(100),
    linkedGuestName: z.string().trim().min(2).max(40).optional(),
  }),
  z.object({
    mode: z.literal("login"),
    pseudo: z.string().trim().min(2).max(40),
    password: z.string().min(6).max(100),
  }),
]);

const updateProfileSchema = z.object({
  pseudo: z.string().trim().min(2).max(40),
  firstName: z.string().trim().min(2).max(40),
});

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

      // Si l'utilisateur associe son nouveau compte a un nom invite deja existant,
      // on fusionne directement l'ancien nom vers le nouveau pseudo sans creer de doublon.
      if (
        data.linkedGuestName !== undefined &&
        data.linkedGuestName.trim().length >= 2
      ) {
        const cleanGuest = sanitizePlainName(data.linkedGuestName).slice(0, 40);
        const guestKey = normalizeComparisonKey(cleanGuest);
        if (guestKey.length >= 2 && guestKey !== normPseudo) {
          const conflictingAccount = await findClubAccountResilient(guestKey);
          if (conflictingAccount === null) {
            await savePersistedSeasonState(
              ({ directory, games, adjustments, markAdminPurge }) => {
                for (const [gId, game] of games.entries()) {
                  let changed = false;
                  const replaceIfGuest = (name: string): string => {
                    if (normalizeComparisonKey(name) === guestKey) {
                      changed = true;
                      return cleanPseudo;
                    }
                    return name;
                  };
                  const nextA0 = replaceIfGuest(game.teamA[0]);
                  const nextA1 = replaceIfGuest(game.teamA[1]);
                  const nextB0 = replaceIfGuest(game.teamB[0]);
                  const nextB1 = replaceIfGuest(game.teamB[1]);
                  if (changed) {
                    const uniq = new Set([
                      normalizeComparisonKey(nextA0),
                      normalizeComparisonKey(nextA1),
                      normalizeComparisonKey(nextB0),
                      normalizeComparisonKey(nextB1),
                    ]);
                    if (uniq.size === 4) {
                      games.set(gId, {
                        ...game,
                        teamA: [nextA0, nextA1],
                        teamB: [nextB0, nextB1],
                      });
                    }
                  }
                }
                const oldDir = directory.get(guestKey);
                if (oldDir !== undefined) {
                  if (!directory.has(normPseudo)) {
                    directory.set(normPseudo, {
                      ...oldDir,
                      name: cleanPseudo,
                      normalizedKey: normPseudo,
                      addedByPseudo: cleanPseudo,
                    });
                  }
                  directory.delete(guestKey);
                }
                const oldAdj = adjustments.get(guestKey);
                if (oldAdj !== undefined) {
                  const curAdj = adjustments.get(normPseudo);
                  if (curAdj !== undefined) {
                    adjustments.set(normPseudo, {
                      ...curAdj,
                      bonusPoints: curAdj.bonusPoints + oldAdj.bonusPoints,
                      bonusWins: curAdj.bonusWins + oldAdj.bonusWins,
                      bonusLosses: curAdj.bonusLosses + oldAdj.bonusLosses,
                      updatedAt: new Date().toISOString(),
                    });
                  } else {
                    adjustments.set(normPseudo, {
                      ...oldAdj,
                      playerKey: normPseudo,
                      displayName: cleanPseudo,
                      updatedAt: new Date().toISOString(),
                    });
                  }
                  adjustments.delete(guestKey);
                }
                markAdminPurge();
              },
            );
          }
        }
      }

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

    // Mode login : ne cree PAS un nouveau compte fantome sur une faute de frappe
    const existing = await findClubAccountResilient(normPseudo);
    if (existing === null) {
      return NextResponse.json(
        {
          error:
            "Aucun compte trouvé avec ce pseudo. Cliquez sur « Créer » pour associer votre nom existant.",
        },
        { status: 404 },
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

export async function PATCH(request: NextRequest): Promise<NextResponse> {
  try {
    assertTrustedMutationOrigin(request);

    const rateDecision = await checkServerRateLimit({
      bucketKey: getHashedRequestClientKey(request, "club-account-rename"),
      maxAttempts: 12,
      windowSeconds: 300,
      blockSeconds: 600,
    });
    if (!rateDecision.allowed) {
      return NextResponse.json(
        { error: "Trop de modifications récentes. Patientez quelques minutes." },
        {
          status: 429,
          headers: { "Retry-After": String(rateDecision.retryAfterSeconds) },
        },
      );
    }

    const session = await getClubAccountFromCookie();
    if (session === null) {
      return NextResponse.json(
        { error: "Connectez-vous pour modifier votre nom." },
        { status: 401 },
      );
    }

    const rawBody: unknown = await request.json();
    const parsed = updateProfileSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Pseudo et prénom requis (2 à 40 caractères)." },
        { status: 400 },
      );
    }

    const cleanPseudo = sanitizePlainName(parsed.data.pseudo).slice(0, 40);
    const normPseudo = normalizeComparisonKey(cleanPseudo);
    const cleanFirst = sanitizePlainName(parsed.data.firstName).slice(0, 40);

    if (
      normPseudo.length < 2 ||
      cleanFirst.length < 2 ||
      normPseudo.startsWith("passkey:") ||
      normPseudo.startsWith("sys:")
    ) {
      return NextResponse.json(
        { error: "Pseudo ou prénom invalide." },
        { status: 400 },
      );
    }

    const oldNormPseudo = normalizeComparisonKey(session.pseudo);
    let existing = await findClubAccountResilient(oldNormPseudo);
    if (existing === null) {
      const allAccounts = await loadAllClubAccountsResilient();
      for (const acc of allAccounts) {
        if (acc.id === session.accountId) {
          existing = acc;
          break;
        }
      }
    }

    if (existing === null) {
      return NextResponse.json(
        { error: "Compte introuvable. Reconnectez-vous puis réessayez." },
        { status: 404 },
      );
    }

    const pseudoKeyChanged = normPseudo !== existing.normalizedPseudo;
    const pseudoDisplayChanged = cleanPseudo !== existing.pseudo;

    if (pseudoKeyChanged) {
      const conflict = await findClubAccountResilient(normPseudo);
      if (conflict !== null && conflict.id !== existing.id) {
        return NextResponse.json(
          { error: "Ce pseudo est déjà pris par un autre joueur." },
          { status: 409 },
        );
      }
    }

    const updatedRecord: StoredClubAccountRecord = {
      ...existing,
      pseudo: cleanPseudo,
      normalizedPseudo: normPseudo,
      firstName: cleanFirst,
    };

    if (pseudoKeyChanged) {
      await deleteClubAccountByIdResilient(existing.id);
    }
    const saveResult = await upsertClubAccountResilient(updatedRecord);

    let renamedSeason: {
      directory: unknown[];
      games: unknown[];
      resetAt: string | undefined;
    } | null = null;

    if (pseudoKeyChanged || pseudoDisplayChanged) {
      const sourceKey = existing.normalizedPseudo;
      const seasonSnapshot = await savePersistedSeasonState(
        ({ directory, games, adjustments, playerWarnings, markAdminPurge }) => {
          const replaceIfMatch = (name: string): string => {
            if (normalizeComparisonKey(name) === sourceKey) {
              return cleanPseudo;
            }
            return name;
          };

          for (const [gameId, g] of games.entries()) {
            const nextA0 = replaceIfMatch(g.teamA[0]);
            const nextA1 = replaceIfMatch(g.teamA[1]);
            const nextB0 = replaceIfMatch(g.teamB[0]);
            const nextB1 = replaceIfMatch(g.teamB[1]);
            let nextCreator = g.createdByPseudo;
            if (
              typeof nextCreator === "string" &&
              normalizeComparisonKey(nextCreator) === sourceKey
            ) {
              nextCreator = cleanPseudo;
            }
            if (
              nextA0 !== g.teamA[0] ||
              nextA1 !== g.teamA[1] ||
              nextB0 !== g.teamB[0] ||
              nextB1 !== g.teamB[1] ||
              nextCreator !== g.createdByPseudo
            ) {
              games.set(gameId, {
                ...g,
                teamA: [nextA0, nextA1],
                teamB: [nextB0, nextB1],
                createdByPseudo: nextCreator,
              });
            }
          }

          const oldDirEntry = directory.get(sourceKey);
          if (oldDirEntry !== undefined) {
            if (pseudoKeyChanged) {
              directory.delete(sourceKey);
            }
            const existingTargetDir = directory.get(normPseudo);
            if (existingTargetDir !== undefined) {
              directory.set(normPseudo, {
                ...existingTargetDir,
                name: cleanPseudo,
                normalizedKey: normPseudo,
              });
            } else {
              directory.set(normPseudo, {
                ...oldDirEntry,
                name: cleanPseudo,
                normalizedKey: normPseudo,
              });
            }
          }

          const oldAdj = adjustments.get(sourceKey);
          if (oldAdj !== undefined) {
            if (pseudoKeyChanged) {
              adjustments.delete(sourceKey);
            }
            const existingTargetAdj = adjustments.get(normPseudo);
            if (existingTargetAdj !== undefined && pseudoKeyChanged) {
              adjustments.set(normPseudo, {
                ...existingTargetAdj,
                displayName: cleanPseudo,
                bonusPoints: existingTargetAdj.bonusPoints + oldAdj.bonusPoints,
                bonusWins: existingTargetAdj.bonusWins + oldAdj.bonusWins,
                bonusLosses: existingTargetAdj.bonusLosses + oldAdj.bonusLosses,
                updatedAt: new Date().toISOString(),
              });
            } else {
              adjustments.set(normPseudo, {
                ...oldAdj,
                playerKey: normPseudo,
                displayName: cleanPseudo,
                updatedAt: new Date().toISOString(),
              });
            }
          }

          for (const [warnId, warn] of playerWarnings.entries()) {
            if (warn.targetPlayerKey === sourceKey) {
              playerWarnings.set(warnId, {
                ...warn,
                targetPlayerKey: normPseudo,
                targetDisplayName: cleanPseudo,
              });
            }
          }

          markAdminPurge();
        },
      );

      renamedSeason = {
        directory: seasonSnapshot.directory,
        games: seasonSnapshot.games,
        resetAt: seasonSnapshot.resetAt,
      };
    }

    await setClubAccountSessionCookie({
      accountId: updatedRecord.id,
      pseudo: updatedRecord.pseudo,
      firstName: updatedRecord.firstName,
      schoolYear: updatedRecord.schoolYear,
    });

    return NextResponse.json(
      {
        authenticated: true,
        persistedToSupabase: saveResult.persistedToSupabase,
        account: {
          id: updatedRecord.id,
          pseudo: updatedRecord.pseudo,
          firstName: updatedRecord.firstName,
          schoolYear: updatedRecord.schoolYear,
        },
        verifiedPseudos: await listVerifiedPseudos(),
        renamedSeason,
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
