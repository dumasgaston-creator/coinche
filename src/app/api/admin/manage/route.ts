import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/guards";
import { hashSecret } from "@/lib/auth/password";
import {
  assertTrustedMutationOrigin,
  buildSafeErrorResponse,
} from "@/lib/security/http";
import { resetInMemoryRateLimits } from "@/lib/security/rate-limit";
import {
  normalizeComparisonKey,
  sanitizePlainName,
} from "@/lib/security/sanitize";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  deleteClubAccountByIdResilient,
  loadAllClubAccountsResilient,
  updateClubAccountPasswordByIdResilient,
} from "@/lib/supabase/vault-fallback";
import { bumpCasualGameRevision } from "@/lib/casual/casual-store";
import {
  loadPersistedSeasonState,
  savePersistedSeasonState,
  type ArchivedTournamentRecord,
} from "@/lib/casual/season-persistence";

export const dynamic = "force-dynamic";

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

export interface AdminClubAccountRow {
  id: string;
  pseudo: string;
  firstName: string;
  schoolYear: string;
  createdAt: string;
}

const adminManageActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("delete_account"),
    accountId: z.string().min(2).max(120),
  }),
  z.object({
    action: z.literal("reset_account_password"),
    accountId: z.string().min(2).max(120),
    newPassword: z.string().min(6).max(100),
  }),
  z.object({
    action: z.literal("adjust_player_stats"),
    displayName: z.string().trim().min(2).max(40),
    bonusPoints: z.number().int().min(-50000).max(50000),
    bonusWins: z.number().int().min(-500).max(500),
    bonusLosses: z.number().int().min(-500).max(500),
    note: z.string().max(120).optional(),
  }),
  z.object({
    action: z.literal("delete_directory_player"),
    playerKey: z.string().min(1).max(80),
  }),
  z.object({
    action: z.literal("delete_casual_game"),
    gameId: z.string().min(1).max(120),
  }),
  z.object({
    action: z.literal("archive_tournament"),
    archive: z.object({
      id: z.string().min(2).max(120),
      title: z.string().min(2).max(120),
      monthLabel: z.string().min(2).max(120),
      eventDateLabel: z.string().min(2).max(80),
      posterUrl: z.string().max(300).optional(),
      winnerPairLabel: z.string().min(2).max(120),
      finalistPairLabel: z.string().min(2).max(120),
      totalTeams: z.number().int().min(0).max(200),
      totalDealsPlayed: z.number().int().min(0).max(5000),
      standings: z
        .array(
          z.object({
            rank: z.number().int().min(1).max(200),
            pairLabel: z.string().min(1).max(120),
            pointsScored: z.number().int().min(0).max(50000),
            matchesWon: z.number().int().min(0).max(50),
            matchesLost: z.number().int().min(0).max(50),
            stageLabel: z.string().min(1).max(60),
          }),
        )
        .max(200),
      snapshotState: z.unknown().optional(),
    }),
  }),
  z.object({
    action: z.literal("delete_archived_tournament"),
    archiveId: z.string().min(2).max(120),
  }),
  z.object({
    action: z.literal("delete_feedback_idea"),
    feedbackId: z.string().min(2).max(120),
  }),
  z.object({
    action: z.literal("approve_meme"),
    memeId: z.string().min(2).max(120),
  }),
  z.object({
    action: z.literal("delete_meme"),
    memeId: z.string().min(2).max(120),
  }),
  z.object({
    action: z.literal("resolve_dispute"),
    gameId: z.string().min(2).max(120),
  }),
  z.object({
    action: z.literal("edit_casual_game_scores"),
    gameId: z.string().min(2).max(120),
    scoreA: z.number().int().min(0).max(20000),
    scoreB: z.number().int().min(0).max(20000),
    deals: z
      .array(
        z.object({
          id: z.string().min(1).max(120),
          dealNumber: z.number().int().min(1).max(100),
          pointsTeamA: z.number().int().min(0).max(20000),
          pointsTeamB: z.number().int().min(0).max(20000),
          specialTag: z
            .enum([
              "capot",
              "generale",
              "coinche",
              "surcoinche",
              "parlante",
              "belote",
            ])
            .nullable()
            .optional(),
        }),
      )
      .max(100)
      .optional(),
    resolveDispute: z.boolean().optional(),
  }),
  z.object({
    action: z.literal("send_player_warning"),
    targetName: z.string().trim().min(1).max(80),
    kind: z.enum(["cheat_warning", "false_report_warning", "penalty_notice"]),
    penaltyPoints: z.number().int().min(-5000).max(5000).optional(),
    customNote: z.string().max(240).optional(),
    resolveGameId: z.string().max(120).optional(),
  }),
  z.object({
    action: z.literal("unblock_all_ips"),
  }),
  z.object({
    action: z.literal("reset_all_season"),
  }),
  z.object({
    action: z.literal("block_ip_label"),
    ipOrIdentifier: z.string().trim().min(2).max(120),
  }),
]);

export async function GET(): Promise<NextResponse> {
  try {
    await requireAdmin();

    const accounts: AdminClubAccountRow[] = [];
    const blockedBuckets: Array<{
      bucketKey: string;
      attempts: number;
      blockedUntil: string | null;
    }> = [];

    const allClubAccounts = await loadAllClubAccountsResilient();
    for (const r of allClubAccounts) {
      if (
        r.normalizedPseudo.startsWith("passkey:") ||
        r.normalizedPseudo.startsWith("sys:")
      ) {
        continue;
      }
      accounts.push({
        id: r.id,
        pseudo: r.pseudo,
        firstName: r.firstName,
        schoolYear: r.schoolYear,
        createdAt: r.createdAt,
      });
    }

    if (isSupabaseConfigured()) {
      try {
        const adminClient = createSupabaseAdminClient();
        const { data: rlData } = await adminClient
          .from("rate_limit_buckets")
          .select("bucket_key, attempts, blocked_until")
          .order("updated_at", { ascending: false })
          .limit(50);

        if (Array.isArray(rlData)) {
          for (const b of rlData) {
            const typed = b as {
              bucket_key: string;
              attempts: number;
              blocked_until: string | null;
            };
            blockedBuckets.push({
              bucketKey: typed.bucket_key,
              attempts: typed.attempts,
              blockedUntil: typed.blocked_until,
            });
          }
        }
      } catch {
        // Ignore
      }
    }

    const season = await loadPersistedSeasonState();

    return NextResponse.json(
      {
        accounts,
        blockedBuckets,
        season,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return buildSafeErrorResponse(error);
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    assertTrustedMutationOrigin(request);
    await requireAdmin();

    const rawBody: unknown = await request.json();
    const parsed = adminManageActionSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Paramètres d'administration invalides." },
        { status: 400 },
      );
    }

    const data = parsed.data;

    if (data.action === "delete_account") {
      await deleteClubAccountByIdResilient(data.accountId);
      return NextResponse.json(
        { ok: true, message: "Compte supprimé." },
        { status: 200 },
      );
    }

    if (data.action === "reset_account_password") {
      const passwordHash = await hashSecret(data.newPassword);
      await updateClubAccountPasswordByIdResilient(
        data.accountId,
        passwordHash,
      );
      return NextResponse.json(
        { ok: true, message: "Mot de passe du compte mis à jour." },
        { status: 200 },
      );
    }

    if (data.action === "adjust_player_stats") {
      const cleanName = sanitizePlainName(data.displayName);
      const playerKey = normalizeComparisonKey(cleanName);
      const season = await savePersistedSeasonState(({ adjustments, directory }) => {
        if (
          data.bonusPoints === 0 &&
          data.bonusWins === 0 &&
          data.bonusLosses === 0
        ) {
          adjustments.delete(playerKey);
        } else {
          adjustments.set(playerKey, {
            playerKey,
            displayName: cleanName,
            bonusPoints: data.bonusPoints,
            bonusWins: data.bonusWins,
            bonusLosses: data.bonusLosses,
            note: sanitizePlainName(data.note ?? "Ajustement Bureau"),
            updatedAt: new Date().toISOString(),
          });
        }
        if (!directory.has(playerKey)) {
          directory.set(playerKey, {
            id: `dir-${Date.now()}`,
            name: cleanName,
            normalizedKey: playerKey,
            department: "ENSEIRB",
            promoYear: "2A",
            playStyle: "Complet",
            favoriteAnnouncement: "Coinche",
            addedByPseudo: "Bureau",
            createdAt: new Date().toISOString(),
          });
        }
      });

      return NextResponse.json(
        {
          ok: true,
          message: `Classement mis à jour pour ${cleanName}.`,
          season,
        },
        { status: 200 },
      );
    }

    if (data.action === "delete_directory_player") {
      const norm = normalizeComparisonKey(data.playerKey);
      const season = await savePersistedSeasonState(
        ({ directory, games, adjustments, markAdminPurge }) => {
          directory.delete(norm);
          adjustments.delete(norm);
          for (const [gId, g] of games.entries()) {
            const keys = [
              normalizeComparisonKey(g.teamA[0]),
              normalizeComparisonKey(g.teamA[1]),
              normalizeComparisonKey(g.teamB[0]),
              normalizeComparisonKey(g.teamB[1]),
            ];
            if (keys.includes(norm)) {
              games.delete(gId);
            }
          }
          markAdminPurge();
        },
      );
      return NextResponse.json(
        { ok: true, message: "Joueur et ses parties retirés du classement.", season },
        { status: 200 },
      );
    }

    if (data.action === "delete_casual_game") {
      const season = await savePersistedSeasonState(
        ({ games, markAdminPurge }) => {
          games.delete(data.gameId);
          markAdminPurge();
        },
      );
      return NextResponse.json(
        { ok: true, message: "Partie supprimée de l'historique.", season },
        { status: 200 },
      );
    }

    if (data.action === "archive_tournament") {
      const record: ArchivedTournamentRecord = {
        id: data.archive.id,
        title: sanitizePlainName(data.archive.title),
        monthLabel: sanitizePlainName(data.archive.monthLabel),
        eventDateLabel: data.archive.eventDateLabel,
        posterUrl: data.archive.posterUrl ?? "/assets/affiche-soiree.jpg",
        winnerPairLabel: data.archive.winnerPairLabel,
        finalistPairLabel: data.archive.finalistPairLabel,
        totalTeams: data.archive.totalTeams,
        totalDealsPlayed: data.archive.totalDealsPlayed,
        standings: data.archive.standings,
        snapshotState:
          data.archive.snapshotState as ArchivedTournamentRecord["snapshotState"],
        archivedAt: new Date().toISOString(),
      };
      const season = await savePersistedSeasonState(({ archivedTournaments }) => {
        archivedTournaments.set(record.id, record);
      });
      return NextResponse.json(
        {
          ok: true,
          message: `Tournoi « ${record.monthLabel} » clôturé et archivé !`,
          season,
        },
        { status: 200 },
      );
    }

    if (data.action === "delete_archived_tournament") {
      const season = await savePersistedSeasonState(({ archivedTournaments }) => {
        archivedTournaments.delete(data.archiveId);
      });
      return NextResponse.json(
        { ok: true, message: "Archive de tournoi supprimée.", season },
        { status: 200 },
      );
    }

    if (data.action === "delete_feedback_idea") {
      const season = await savePersistedSeasonState(({ feedbackIdeas }) => {
        feedbackIdeas.delete(data.feedbackId);
      });
      return NextResponse.json(
        { ok: true, message: "Suggestion marquée comme traitée.", season },
        { status: 200 },
      );
    }

    if (data.action === "approve_meme") {
      const season = await savePersistedSeasonState(({ communityMemes }) => {
        const existing = communityMemes.get(data.memeId);
        if (existing !== undefined) {
          communityMemes.set(data.memeId, {
            ...existing,
            status: "approved",
          });
        }
      });
      return NextResponse.json(
        { ok: true, message: "Meme approuvé et diffusé sur /live !", season },
        { status: 200 },
      );
    }

    if (data.action === "delete_meme") {
      const season = await savePersistedSeasonState(({ communityMemes }) => {
        communityMemes.delete(data.memeId);
      });
      return NextResponse.json(
        { ok: true, message: "Meme supprimé.", season },
        { status: 200 },
      );
    }

    if (data.action === "resolve_dispute") {
      let foundGame = false;
      const season = await savePersistedSeasonState(
        ({ games, markAdminPurge }) => {
          const existing = games.get(data.gameId);
          if (existing !== undefined) {
            foundGame = true;
            const nowIso = new Date().toISOString();
            games.set(data.gameId, {
              ...existing,
              disputeStatus: "resolved",
              adminEditedAt: nowIso,
              revision: bumpCasualGameRevision(existing),
              updatedAt: nowIso,
            });
            markAdminPurge();
          }
        },
      );
      if (!foundGame) {
        return NextResponse.json(
          { error: "Partie introuvable sur le serveur." },
          { status: 404 },
        );
      }
      return NextResponse.json(
        { ok: true, message: "Signalement enlevé (partie conservée).", season },
        { status: 200 },
      );
    }

    if (data.action === "edit_casual_game_scores") {
      let foundGame = false;
      const season = await savePersistedSeasonState(
        ({ games, markAdminPurge }) => {
          const existing = games.get(data.gameId);
          if (existing === undefined) {
            return;
          }
          foundGame = true;
          let nextDeals = existing.deals;
          const nextScoreA = data.scoreA;
          const nextScoreB = data.scoreB;

          if (data.deals !== undefined) {
            nextDeals = data.deals.map((d, idx) => ({
              id: d.id,
              dealNumber: idx + 1,
              pointsTeamA: d.pointsTeamA,
              pointsTeamB: d.pointsTeamB,
              specialTag: d.specialTag ?? null,
            }));
          }

          let nextWinner: "team_a" | "team_b" | null = existing.winnerSide;
          if (existing.status === "completed") {
            if (nextScoreA > nextScoreB) {
              nextWinner = "team_a";
            } else if (nextScoreB > nextScoreA) {
              nextWinner = "team_b";
            } else {
              nextWinner = null;
            }
          }

          let nextDisputeStatus = existing.disputeStatus ?? null;
          if (data.resolveDispute === true) {
            nextDisputeStatus = "resolved";
          }

          const nowIso = new Date().toISOString();
          games.set(data.gameId, {
            ...existing,
            scoreA: nextScoreA,
            scoreB: nextScoreB,
            deals: nextDeals,
            winnerSide: nextWinner,
            disputeStatus: nextDisputeStatus,
            adminEditedAt: nowIso,
            revision: bumpCasualGameRevision(existing),
            updatedAt: nowIso,
          });
          markAdminPurge();
        },
      );

      if (!foundGame) {
        return NextResponse.json(
          { error: "Partie introuvable." },
          { status: 404 },
        );
      }

      return NextResponse.json(
        {
          ok: true,
          message: `Score du match mis à jour (${data.scoreA} – ${data.scoreB}) et classements recalculés !`,
          season,
        },
        { status: 200 },
      );
    }

    if (data.action === "send_player_warning") {
      // Extrait le pseudo s'il y a un format "Prenom (@Pseudo)"
      let extractedTarget = data.targetName.trim();
      const atMatch = extractedTarget.match(/@([a-zA-Z0-9._-]+)/);
      if (atMatch !== null && atMatch[1] !== undefined) {
        extractedTarget = atMatch[1];
      }
      const cleanTarget = sanitizePlainName(extractedTarget);
      const targetKey = normalizeComparisonKey(cleanTarget);

      const penaltyPts = data.penaltyPoints ?? 0;

      let title = "AVERTISSEMENT BUREAU COINCH'EIRB";
      let message =
        "Tu ne perds pas de points cette fois-ci, mais la prochaine fois c'est une sanction directe au classement !";

      if (data.kind === "false_report_warning") {
        title = "ATTENTION · SIGNALEMENT ABUSIF";
        if (penaltyPts < 0) {
          message = `Ton signalement a été jugé faux par l'Admin. Sanction appliquée : ${penaltyPts} Elo au classement.`;
        } else {
          message =
            "Fais attention, ton signalement est faux ! Les faux signalements abusifs seront sanctionnés par une perte d'Elo.";
        }
      } else if (data.kind === "penalty_notice") {
        let absPts = 100;
        if (penaltyPts !== 0) {
          absPts = Math.abs(penaltyPts);
        }
        title = `SANCTION APPLIQUÉE (-${absPts} ELO)`;
        message = `Le Bureau Coinch'Eirb t'a retiré ${absPts} points Elo au classement suite à une triche ou contestation confirmée.`;
      } else if (penaltyPts < 0) {
        title = `SANCTION BUREAU (${penaltyPts} ELO)`;
        message = `Le Bureau Coinch'Eirb a appliqué un ajustement de ${penaltyPts} Elo sur ton compte.`;
      }

      if (
        data.customNote !== undefined &&
        data.customNote.trim().length > 0
      ) {
        message = `${message} Motif : ${sanitizePlainName(data.customNote).slice(0, 200)}`;
      }

      const warnId = `warn-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      const season = await savePersistedSeasonState(
        ({ games, adjustments, directory, playerWarnings, markAdminPurge }) => {
          playerWarnings.set(warnId, {
            id: warnId,
            targetPlayerKey: targetKey,
            targetDisplayName: cleanTarget,
            kind: data.kind,
            title,
            message,
            createdAt: new Date().toISOString(),
          });

          if (penaltyPts !== 0) {
            const existingAdj = adjustments.get(targetKey);
            const nextBonus = (existingAdj?.bonusPoints ?? 0) + penaltyPts;
            adjustments.set(targetKey, {
              playerKey: targetKey,
              displayName: existingAdj?.displayName ?? cleanTarget,
              bonusPoints: nextBonus,
              bonusWins: existingAdj?.bonusWins ?? 0,
              bonusLosses: existingAdj?.bonusLosses ?? 0,
              note:
                sanitizePlainName(data.customNote ?? title).slice(0, 120) ||
                "Sanction Admin",
              updatedAt: new Date().toISOString(),
            });
            if (!directory.has(targetKey)) {
              directory.set(targetKey, {
                id: `dir-${Date.now()}`,
                name: cleanTarget,
                normalizedKey: targetKey,
                department: "ENSEIRB",
                promoYear: "2A",
                playStyle: "Complet",
                favoriteAnnouncement: "Coinche",
                addedByPseudo: "Bureau",
                createdAt: new Date().toISOString(),
              });
            }
          }

          if (
            data.resolveGameId !== undefined &&
            data.resolveGameId.length > 0
          ) {
            const g = games.get(data.resolveGameId);
            if (g !== undefined) {
              games.set(data.resolveGameId, {
                ...g,
                disputeStatus: "resolved",
                adminEditedAt: new Date().toISOString(),
              });
              markAdminPurge();
            }
          }
        },
      );

      let resultMsg = `Pop-up d'avertissement envoyé à « ${cleanTarget} » !`;
      if (penaltyPts !== 0) {
        resultMsg = `Sanction (${penaltyPts} Elo) + pop-up envoyés à « ${cleanTarget} » !`;
      }

      return NextResponse.json(
        {
          ok: true,
          message: resultMsg,
          season,
        },
        { status: 200 },
      );
    }

    if (data.action === "reset_all_season") {
      const season = await savePersistedSeasonState(
        ({
          directory,
          games,
          archivedTournaments,
          adjustments,
          markAdminPurge,
        }) => {
          directory.clear();
          games.clear();
          archivedTournaments.clear();
          adjustments.clear();
          markAdminPurge();
        },
      );
      return NextResponse.json(
        {
          ok: true,
          message:
            "Classement annuel, parties libres et historique remis intégralement à zéro !",
          season,
        },
        { status: 200 },
      );
    }

    if (data.action === "unblock_all_ips") {
      resetInMemoryRateLimits();
      if (isSupabaseConfigured()) {
        try {
          const adminClient = createSupabaseAdminClient();
          await adminClient
            .from("rate_limit_buckets")
            .delete()
            .neq("bucket_key", "");
        } catch {
          // Ignore
        }
      }
      return NextResponse.json(
        {
          ok: true,
          message: "Tous les verrouillages IP anti-bruteforce ont été levés.",
        },
        { status: 200 },
      );
    }

    // block_ip_label
    if (isSupabaseConfigured()) {
      try {
        const adminClient = createSupabaseAdminClient();
        const blockedUntil = new Date(
          Date.now() + 24 * 60 * 60 * 1000,
        ).toISOString();
        await adminClient.from("rate_limit_buckets").upsert(
          {
            bucket_key: `manual-block:${sanitizePlainName(data.ipOrIdentifier)}`,
            attempts: 99,
            window_started_at: new Date().toISOString(),
            blocked_until: blockedUntil,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "bucket_key" },
        );
      } catch {
        // Ignore
      }
    }

    return NextResponse.json(
      {
        ok: true,
        message: `Blocage enregistré pour "${data.ipOrIdentifier}" (24h).`,
      },
      { status: 200 },
    );
  } catch (error) {
    return buildSafeErrorResponse(error);
  }
}
