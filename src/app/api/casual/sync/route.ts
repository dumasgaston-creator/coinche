import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  getAdminSessionFromCookie,
  getClubAccountFromCookie,
} from "@/lib/auth/session";
import {
  loadPersistedSeasonState,
  savePersistedSeasonState,
} from "@/lib/casual/season-persistence";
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
import { loadAllClubAccountsResilient } from "@/lib/supabase/vault-fallback";
import {
  bumpCasualGameRevision,
  getEffectiveCasualGameRevision,
  type CasualGameRecord,
  type EnseirbDepartment,
  type EnseirbPromoYear,
  type SchoolPlayerDirectoryEntry,
} from "@/lib/casual/casual-store";
import { resolveCanonicalPlayerName } from "@/lib/casual/player-aliases";

export const dynamic = "force-dynamic";

const departmentSchema = z.enum([
  "Informatique",
  "Électronique",
  "Télécoms",
  "Matmeca",
  "RSI",
  "ENSEIRB",
]);

const promoSchema = z.enum(["1A", "2A", "3A", "Alumni"]);

const directoryEntrySchema = z.object({
  id: z.string().min(2).max(120),
  name: z.string().trim().min(2).max(40),
  department: departmentSchema,
  promoYear: promoSchema,
  playStyle: z.string().trim().min(2).max(60),
  favoriteAnnouncement: z.string().trim().min(2).max(40),
});

const casualDealSchema = z.object({
  id: z.string().min(1).max(120),
  dealNumber: z.number().int().min(1).max(60),
  pointsTeamA: z.number().int().min(0).max(5000),
  pointsTeamB: z.number().int().min(0).max(5000),
  specialTag: z
    .enum(["capot", "generale", "coinche", "surcoinche", "parlante", "belote"])
    .nullable(),
});

const casualGameSchema = z.object({
  id: z.string().min(2).max(120),
  createdAt: z.string().min(10).max(60),
  completedAt: z.string().max(60).nullable(),
  locationLabel: z.string().min(1).max(40),
  targetScore: z.number().int().min(100).max(5000).nullable(),
  teamA: z.tuple([z.string().min(1).max(40), z.string().min(1).max(40)]),
  teamB: z.tuple([z.string().min(1).max(40), z.string().min(1).max(40)]),
  scoreA: z.number().int().min(0).max(20000),
  scoreB: z.number().int().min(0).max(20000),
  deals: z.array(casualDealSchema).max(60),
  status: z.enum(["in_progress", "completed"]),
  winnerSide: z.enum(["team_a", "team_b"]).nullable(),
  createdByPseudo: z.string().max(60).nullable().optional(),
  disputeStatus: z.enum(["open", "resolved"]).nullable().optional(),
  disputeBy: z.string().max(60).nullable().optional(),
  disputeReason: z.string().max(300).nullable().optional(),
  disputeAt: z.string().max(80).nullable().optional(),
  disputeDealNumber: z.number().int().min(1).max(60).nullable().optional(),
  disputeTarget: z.string().max(80).nullable().optional(),
  adminEditedAt: z.string().max(80).nullable().optional(),
  revision: z.number().int().min(0).max(100000).optional(),
  updatedAt: z.string().max(80).nullable().optional(),
  localOnly: z.boolean().optional(),
});

const casualSyncActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("upsert_player"),
    player: directoryEntrySchema,
  }),
  z.object({
    action: z.literal("upsert_game"),
    game: casualGameSchema,
  }),
  z.object({
    action: z.literal("delete_game"),
    gameId: z.string().min(2).max(120),
  }),
  z.object({
    action: z.literal("claim_guest_name"),
    guestName: z.string().trim().min(2).max(40),
  }),
  z.object({
    action: z.literal("submit_feedback"),
    authorLabel: z.string().trim().max(60).optional(),
    message: z.string().trim().min(3).max(600),
  }),
  z.object({
    action: z.literal("submit_meme"),
    meme: z.object({
      id: z.string().min(2).max(120),
      imageUrl: z.string().min(10).max(650_000),
      caption: z.string().max(100),
      authorName: z.string().max(60),
      category: z.enum([
        "coinche",
        "capot",
        "generale",
        "chute",
        "elimination",
        "ambiance",
      ]),
      createdAt: z.string().max(60),
    }),
  }),
  z.object({
    action: z.literal("ack_warning"),
    warningId: z.string().min(2).max(120),
  }),
  z.object({
    action: z.literal("set_player_promo"),
    promoLevel: z.enum(["1A", "2A", "3A+"]),
  }),
]);

export async function GET(): Promise<NextResponse> {
  const snapshot = await loadPersistedSeasonState();
  return NextResponse.json(snapshot, {
    status: 200,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    assertTrustedMutationOrigin(request);

    const rateDecision = await checkServerRateLimit({
      bucketKey: getHashedRequestClientKey(request, "casual-sync-api"),
      maxAttempts: 60,
      windowSeconds: 60,
      blockSeconds: 120,
    });
    if (!rateDecision.allowed) {
      return NextResponse.json(
        { error: "Trop de requêtes. Patientez quelques secondes." },
        { status: 429 },
      );
    }

    const rawBody: unknown = await request.json();
    const parsed = casualSyncActionSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Données de synchronisation invalides." },
        { status: 400 },
      );
    }

    const clubSession = await getClubAccountFromCookie();
    const adminSession = await getAdminSessionFromCookie();

    if (parsed.data.action === "upsert_player") {
      if (clubSession === null && adminSession === null) {
        return NextResponse.json(
          {
            error:
              "Connecte-toi à ton compte Coinch'Eirb (en haut à droite) pour ajouter un joueur.",
          },
          { status: 401 },
        );
      }

      const p = parsed.data.player;
      const cleanName = sanitizePlainName(p.name);
      const normKey = normalizeComparisonKey(cleanName);
      if (normKey.length < 2) {
        return NextResponse.json(
          { error: "Nom de joueur invalide." },
          { status: 400 },
        );
      }

      let addedBy = "admin";
      if (clubSession !== null) {
        addedBy = clubSession.pseudo;
      }

      const entry: SchoolPlayerDirectoryEntry = {
        id: p.id,
        name: cleanName,
        normalizedKey: normKey,
        department: p.department as EnseirbDepartment,
        promoYear: p.promoYear as EnseirbPromoYear,
        playStyle: sanitizePlainName(p.playStyle).slice(0, 48),
        favoriteAnnouncement: sanitizePlainName(p.favoriteAnnouncement).slice(
          0,
          36,
        ),
        addedByPseudo: addedBy,
        createdAt: new Date().toISOString(),
      };

      await savePersistedSeasonState(({ directory }) => {
        directory.set(normKey, entry);
      });

      return NextResponse.json({ ok: true, entry }, { status: 200 });
    }

    if (parsed.data.action === "delete_game") {
      const targetId = parsed.data.gameId;
      await savePersistedSeasonState(({ games, markAdminPurge }) => {
        const existing = games.get(targetId);
        // Anti-triche serveur : un joueur ne peut annuler/supprimer une partie que si moins de 2 donnes ont ete jouees
        if (
          existing !== undefined &&
          (existing.deals.length < 2 || adminSession !== null)
        ) {
          games.delete(targetId);
          markAdminPurge();
        }
      });
      return NextResponse.json({ ok: true }, { status: 200 });
    }

    if (parsed.data.action === "claim_guest_name") {
      if (clubSession === null) {
        return NextResponse.json(
          {
            error:
              "Connecte-toi d'abord à ton compte (en haut à droite) pour rallier un prénom sans compte.",
          },
          { status: 401 },
        );
      }

      const cleanGuest = sanitizePlainName(parsed.data.guestName);
      const guestKey = normalizeComparisonKey(cleanGuest);
      const targetPseudo = sanitizePlainName(clubSession.pseudo);
      const targetKey = normalizeComparisonKey(targetPseudo);

      if (guestKey.length < 2 || guestKey === targetKey) {
        return NextResponse.json(
          { error: "Prénom invité invalide ou déjà identique à ton pseudo." },
          { status: 400 },
        );
      }

      // Securite anti-usurpation : impossible de rallier un nom qui appartient deja a un compte verifie
      const allAccounts = await loadAllClubAccountsResilient();
      for (const acc of allAccounts) {
        if (
          acc.normalizedPseudo.startsWith("passkey:") ||
          acc.normalizedPseudo.startsWith("sys:")
        ) {
          continue;
        }
        if (acc.normalizedPseudo === guestKey && acc.id !== clubSession.accountId) {
          return NextResponse.json(
            {
              error:
                "Ce nom correspond déjà à un compte vérifié existant. Impossible de se rallier au profil d'un autre compte.",
            },
            { status: 409 },
          );
        }
      }

      let migratedGamesCount = 0;
      let migratedTournamentsCount = 0;

      const snapshot = await savePersistedSeasonState(
        ({
          directory,
          games,
          adjustments,
          archivedTournaments,
          playerAliases,
          markAdminPurge,
        }) => {
          playerAliases.set(guestKey, targetPseudo);

          for (const [archId, arch] of archivedTournaments.entries()) {
            const snap = arch.snapshotState;
            if (snap === undefined || snap === null || !Array.isArray(snap.teams)) {
              continue;
            }
            let archChanged = false;
            const nextTeams = snap.teams.map((team) => {
              let p1Linked = team.player1LinkedAccount;
              let p2Linked = team.player2LinkedAccount;
              const p1Key = normalizeComparisonKey(team.player1Name);
              const p2Key = normalizeComparisonKey(team.player2Name);
              const p1LinkedKey = normalizeComparisonKey(p1Linked ?? "");
              const p2LinkedKey = normalizeComparisonKey(p2Linked ?? "");

              if (
                p1Key === guestKey &&
                (p1LinkedKey.length === 0 || p1LinkedKey === guestKey)
              ) {
                p1Linked = targetPseudo;
                archChanged = true;
              }
              if (
                p2Key === guestKey &&
                (p2LinkedKey.length === 0 || p2LinkedKey === guestKey)
              ) {
                p2Linked = targetPseudo;
                archChanged = true;
              }
              if (
                p1Linked === team.player1LinkedAccount &&
                p2Linked === team.player2LinkedAccount
              ) {
                return team;
              }
              return {
                ...team,
                player1LinkedAccount: p1Linked,
                player2LinkedAccount: p2Linked,
              };
            });
            if (archChanged) {
              migratedTournamentsCount += 1;
              archivedTournaments.set(archId, {
                ...arch,
                snapshotState: {
                  ...snap,
                  teams: nextTeams,
                },
              });
            }
          }

          for (const [gId, game] of games.entries()) {
            let changed = false;
            const replaceIfGuest = (name: string): string => {
              if (normalizeComparisonKey(name) === guestKey) {
                changed = true;
                return targetPseudo;
              }
              return name;
            };
            const nextA0 = replaceIfGuest(game.teamA[0]);
            const nextA1 = replaceIfGuest(game.teamA[1]);
            const nextB0 = replaceIfGuest(game.teamB[0]);
            const nextB1 = replaceIfGuest(game.teamB[1]);

            if (changed) {
              // Evite les doublons si le joueur avait joue contre le nom invite dans la meme partie
              const uniqueSet = new Set([
                normalizeComparisonKey(nextA0),
                normalizeComparisonKey(nextA1),
                normalizeComparisonKey(nextB0),
                normalizeComparisonKey(nextB1),
              ]);
              if (uniqueSet.size === 4) {
                migratedGamesCount += 1;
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
            if (!directory.has(targetKey)) {
              directory.set(targetKey, {
                ...oldDir,
                name: targetPseudo,
                normalizedKey: targetKey,
                addedByPseudo: targetPseudo,
              });
            }
            directory.delete(guestKey);
          }

          const oldAdj = adjustments.get(guestKey);
          if (oldAdj !== undefined) {
            const curAdj = adjustments.get(targetKey);
            if (curAdj !== undefined) {
              adjustments.set(targetKey, {
                ...curAdj,
                bonusPoints: curAdj.bonusPoints + oldAdj.bonusPoints,
                bonusWins: curAdj.bonusWins + oldAdj.bonusWins,
                bonusLosses: curAdj.bonusLosses + oldAdj.bonusLosses,
                updatedAt: new Date().toISOString(),
              });
            } else {
              adjustments.set(targetKey, {
                ...oldAdj,
                playerKey: targetKey,
                displayName: targetPseudo,
                updatedAt: new Date().toISOString(),
              });
            }
            adjustments.delete(guestKey);
          }

          markAdminPurge();
        },
      );

      const summaryParts: string[] = [];
      if (migratedGamesCount > 0) {
        summaryParts.push(`${migratedGamesCount} partie(s) BAR`);
      }
      if (migratedTournamentsCount > 0) {
        summaryParts.push(`${migratedTournamentsCount} tournoi(s)`);
      }
      let summaryLabel = "alias enregistré";
      if (summaryParts.length > 0) {
        summaryLabel = `${summaryParts.join(" et ")} récupéré(s)`;
      }

      return NextResponse.json(
        {
          ok: true,
          migratedGamesCount,
          migratedTournamentsCount,
          message: `Profil « ${cleanGuest} » rallié à ton compte @${targetPseudo} (${summaryLabel}) !`,
          snapshot,
        },
        { status: 200 },
      );
    }

    if (parsed.data.action === "submit_feedback") {
      let author = "Anonyme";
      if (clubSession !== null) {
        author = `@${clubSession.pseudo} (${clubSession.firstName})`;
      } else if (
        parsed.data.authorLabel !== undefined &&
        parsed.data.authorLabel.trim().length > 0
      ) {
        author = sanitizePlainName(parsed.data.authorLabel).slice(0, 50);
      }

      const cleanMsg = sanitizePlainName(parsed.data.message).slice(0, 600);
      if (cleanMsg.length < 3) {
        return NextResponse.json(
          { error: "Écris au moins quelques mots pour ton idée." },
          { status: 400 },
        );
      }

      const ideaId = `fb-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      await savePersistedSeasonState(({ feedbackIdeas }) => {
        feedbackIdeas.set(ideaId, {
          id: ideaId,
          authorLabel: author,
          message: cleanMsg,
          createdAt: new Date().toISOString(),
        });
      });

      return NextResponse.json(
        { ok: true, message: "Merci ! Ton idée a bien été transmise au Bureau." },
        { status: 201 },
      );
    }

    if (parsed.data.action === "submit_meme") {
      const m = parsed.data.meme;
      const urlTrimmed = m.imageUrl.trim();
      const isValidImage =
        (urlTrimmed.startsWith("/assets/") && !urlTrimmed.includes("..")) ||
        urlTrimmed.startsWith("data:image/jpeg;base64,") ||
        urlTrimmed.startsWith("data:image/png;base64,") ||
        urlTrimmed.startsWith("data:image/webp;base64,");
      if (!isValidImage) {
        return NextResponse.json(
          { error: "Format d'image non autorisé." },
          { status: 400 },
        );
      }

      let author = sanitizePlainName(m.authorName).slice(0, 40) || "Anonyme BAR";
      if (clubSession !== null) {
        author = `@${clubSession.pseudo}`;
      }

      await savePersistedSeasonState(({ communityMemes }) => {
        if (communityMemes.size >= 40) {
          return;
        }
        communityMemes.set(m.id, {
          id: m.id,
          imageUrl: urlTrimmed,
          caption: sanitizePlainName(m.caption).slice(0, 80) || "Meme Coinch'Eirb",
          authorName: author,
          category: m.category,
          status: "pending",
          isBuiltin: false,
          createdAt: m.createdAt || new Date().toISOString(),
        });
      });

      return NextResponse.json(
        { ok: true, message: "Meme envoyé ! L'admin est notifié pour validation." },
        { status: 201 },
      );
    }

    if (parsed.data.action === "ack_warning") {
      const targetWarnId = parsed.data.warningId;
      await savePersistedSeasonState(({ playerWarnings }) => {
        playerWarnings.delete(targetWarnId);
      });
      return NextResponse.json({ ok: true }, { status: 200 });
    }

    if (parsed.data.action === "set_player_promo") {
      if (clubSession === null) {
        return NextResponse.json(
          { error: "Connecte-toi pour enregistrer ta promotion." },
          { status: 401 },
        );
      }
      const promoLevel = parsed.data.promoLevel;
      let dirPromo: EnseirbPromoYear = "2A";
      if (promoLevel === "1A") {
        dirPromo = "1A";
      } else if (promoLevel === "3A+") {
        dirPromo = "3A";
      }

      const snapshot = await savePersistedSeasonState(
        ({ playerPromos, playerAliases, directory }) => {
          const aliasObj: Record<string, string> = {};
          for (const [k, v] of playerAliases.entries()) {
            aliasObj[k] = v;
          }
          const canonPseudo = resolveCanonicalPlayerName(
            clubSession.pseudo,
            aliasObj,
          );
          const canonKey = normalizeComparisonKey(canonPseudo);
          const rawKey = normalizeComparisonKey(clubSession.pseudo);

          if (canonKey.length >= 2) {
            playerPromos.set(canonKey, promoLevel);
          }
          if (rawKey.length >= 2 && rawKey !== canonKey) {
            playerPromos.set(rawKey, promoLevel);
          }

          const existingDir = directory.get(canonKey);
          if (existingDir !== undefined) {
            directory.set(canonKey, {
              ...existingDir,
              promoYear: dirPromo,
            });
          } else {
            directory.set(canonKey, {
              id: `dir-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
              name: canonPseudo || clubSession.pseudo,
              normalizedKey: canonKey,
              department: "ENSEIRB",
              promoYear: dirPromo,
              playStyle: "Régulier au BAR",
              favoriteAnnouncement: "Coinche ×2",
              addedByPseudo: clubSession.pseudo,
              createdAt: new Date().toISOString(),
            });
          }
        },
      );

      return NextResponse.json(
        {
          ok: true,
          promoLevel,
          playerPromos: snapshot.playerPromos ?? {},
        },
        { status: 200 },
      );
    }

    const g = parsed.data.game;
    const cleanGame: CasualGameRecord = {
      ...g,
      locationLabel: sanitizePlainName(g.locationLabel) || "Au BAR",
      teamA: [sanitizePlainName(g.teamA[0]), sanitizePlainName(g.teamA[1])],
      teamB: [sanitizePlainName(g.teamB[0]), sanitizePlainName(g.teamB[1])],
    };

    // Secu : une partie marquee localOnly ne doit jamais etre enregistree cote serveur
    if (cleanGame.localOnly === true) {
      return NextResponse.json({ ok: true, game: cleanGame }, { status: 200 });
    }

    let persistedGame: CasualGameRecord = cleanGame;

    await savePersistedSeasonState(({ games }) => {
      const existing = games.get(cleanGame.id);
      if (existing !== undefined && existing.adminEditedAt !== undefined && existing.adminEditedAt !== null) {
        const existingAdminTs = existing.adminEditedAt;
        const incomingAdminTs = cleanGame.adminEditedAt ?? "";
        const incomingDisputeTs = cleanGame.disputeAt ?? "";

        // Un client avec une copie locale perimee ne peut JAMAIS ecraser une correction
        // ou une cloture de signalement validee par l'Administrateur.
        if (incomingAdminTs < existingAdminTs) {
          if (
            cleanGame.disputeStatus === "open" &&
            incomingDisputeTs.length > 0 &&
            incomingDisputeTs > existingAdminTs
          ) {
            persistedGame = {
              ...existing,
              disputeStatus: "open",
              disputeBy: cleanGame.disputeBy,
              disputeReason: cleanGame.disputeReason,
              disputeAt: cleanGame.disputeAt,
              disputeDealNumber: cleanGame.disputeDealNumber,
              disputeTarget: cleanGame.disputeTarget,
              revision: bumpCasualGameRevision(existing),
              updatedAt: new Date().toISOString(),
            };
            games.set(cleanGame.id, persistedGame);
          } else {
            persistedGame = existing;
          }
          return;
        }
      }

      // Garde anti-resurrection : un POST perime (revision inferieure) ne peut jamais ecraser une annulation recente
      if (existing !== undefined) {
        const existingRev = getEffectiveCasualGameRevision(existing);
        const incomingRev = getEffectiveCasualGameRevision(cleanGame);
        if (incomingRev < existingRev) {
          if (
            cleanGame.disputeStatus === "open" &&
            existing.disputeStatus !== "open"
          ) {
            persistedGame = {
              ...existing,
              disputeStatus: "open",
              disputeBy: cleanGame.disputeBy,
              disputeReason: cleanGame.disputeReason,
              disputeAt: cleanGame.disputeAt,
              disputeDealNumber: cleanGame.disputeDealNumber,
              disputeTarget: cleanGame.disputeTarget,
              revision: bumpCasualGameRevision(existing),
              updatedAt: new Date().toISOString(),
            };
            games.set(cleanGame.id, persistedGame);
          } else {
            persistedGame = existing;
          }
          return;
        }
      }

      persistedGame = cleanGame;
      games.set(cleanGame.id, cleanGame);
    });

    return NextResponse.json({ ok: true, game: persistedGame }, { status: 200 });
  } catch (error) {
    return buildSafeErrorResponse(error);
  }
}
