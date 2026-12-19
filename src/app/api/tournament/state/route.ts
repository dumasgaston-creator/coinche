import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  AuthGuardError,
  getOptionalAuthenticatedProfile,
  requireAdmin,
} from "@/lib/auth/guards";
import {
  getClubAccountFromCookie,
  getTableScorerFromCookie,
} from "@/lib/auth/session";
import {
  doesClubAccountPlayAtTable,
  evaluateTableScorerAccess,
} from "@/lib/auth/table-code";
import {
  assertTrustedMutationOrigin,
  buildSafeErrorResponse,
  getHashedRequestClientKey,
} from "@/lib/security/http";
import { checkServerRateLimit } from "@/lib/security/rate-limit";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  isSupabaseBackendConfigured,
  readSnapshotRowResilient,
  writeSnapshotRowResilient,
} from "@/lib/supabase/vault-fallback";
import {
  createDefaultUnifiedTournamentState,
  findUnifiedTeam,
  type UnifiedTournamentState,
} from "@/lib/tournament/live-store-types";
import { normalizeUploadedExcelTournamentState } from "@/lib/tournament/excel-test-tournament";
import {
  ReducerLockError,
  applyAdminForceUpdateMatchReducer,
  applyDirectFinalScoreReducer,
  applyEditDealReducer,
  applyLiveAnnouncementReducer,
  applyRecordDealReducer,
  applyTableAlertReducer,
  isValidUnifiedTournamentState,
} from "@/lib/tournament/state-reducers";

export const dynamic = "force-dynamic";

const SNAPSHOT_ID = "active-tournament";
const MAX_SNAPSHOT_BYTES = 1_600_000;

let serverSnapshotWriteChain: Promise<unknown> = Promise.resolve();

function runSerializedSnapshotWrite<T>(task: () => Promise<T>): Promise<T> {
  const next = serverSnapshotWriteChain.then(task, task);
  serverSnapshotWriteChain = next.catch(() => undefined);
  return next;
}

function isSupabaseRealtimeConfigured(): boolean {
  return isSupabaseBackendConfigured();
}

const announcementTypeSchema = z.enum([
  "capot",
  "generale",
  "coinche",
  "surcoinche",
]);
const announcementOutcomeSchema = z.enum(["passed", "failed"]);
const livePopupPhaseSchema = z.enum(["announced", "passed", "failed"]);
const alertTypeSchema = z.enum(["referee_call", "abandon_request"]);

const syncActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("record_deal"),
    payload: z.object({
      matchId: z.string().min(1).max(120),
      pointsTeamA: z.number().int().min(0).max(5000),
      pointsTeamB: z.number().int().min(0).max(5000),
      specialAnnouncement: announcementTypeSchema.nullable(),
      announcementOutcome: announcementOutcomeSchema.nullable(),
      parlantePenalty: z.boolean(),
    }),
  }),
  z.object({
    action: z.literal("edit_deal"),
    payload: z.object({
      matchId: z.string().min(1).max(120),
      dealId: z.string().min(1).max(120),
      pointsTeamA: z.number().int().min(0).max(5000),
      pointsTeamB: z.number().int().min(0).max(5000),
      parlantePenalty: z.boolean(),
    }),
  }),
  z.object({
    action: z.literal("record_direct_score"),
    payload: z.object({
      matchId: z.string().min(1).max(120),
      scoreTeamA: z.number().int().min(0).max(5000),
      scoreTeamB: z.number().int().min(0).max(5000),
    }),
  }),
  z.object({
    action: z.literal("submit_alert"),
    payload: z.object({
      matchId: z.string().min(1).max(120),
      tableNumber: z.number().int().min(1).max(99),
      teamId: z.string().min(1).max(120),
      teamName: z.string().min(1).max(120),
      alertType: alertTypeSchema,
      message: z.string().min(1).max(300),
      applyImmediateForfeit: z.boolean(),
    }),
  }),
  z.object({
    action: z.literal("broadcast_announcement"),
    payload: z.object({
      announcementId: z.string().min(1).max(120),
      matchId: z.string().min(1).max(120),
      tableNumber: z.number().int().min(1).max(99),
      teamId: z.string().max(120).nullable(),
      teamName: z.string().min(1).max(120),
      opponentName: z.string().max(120).nullable(),
      announcementType: announcementTypeSchema,
      phase: livePopupPhaseSchema,
      pointsAwarded: z.number().int().min(0).max(5000).nullable(),
      contractNote: z.string().max(160).nullable(),
    }),
  }),
  z.object({
    action: z.literal("broadcast_special_event"),
    payload: z.object({
      specialKind: z.enum([
        "elimination",
        "almost_there",
        "champion",
        "first_deal",
      ]),
      tableNumber: z.number().int().min(1).max(99),
      teamName: z.string().min(1).max(120),
      opponentName: z.string().max(120).nullable(),
      pointsAwarded: z.number().int().min(0).max(5000).nullable(),
      customHeadline: z.string().min(1).max(120),
      customBadge: z.string().min(1).max(120),
      contractNote: z.string().max(160).nullable(),
    }),
  }),
  z.object({
    action: z.literal("admin_replace_state"),
    payload: z.object({
      state: z.unknown(),
      popupEvent: z.record(z.unknown()).nullable().optional(),
    }),
  }),
  z.object({
    action: z.literal("admin_force_update_match"),
    payload: z.object({
      matchId: z.string().min(1).max(120),
      scoreTeamA: z.number().int().min(0).max(5000),
      scoreTeamB: z.number().int().min(0).max(5000),
      status: z.enum(["pending", "in_progress", "completed", "forfeit", "bye"]),
      lockedByAdmin: z.boolean(),
      forfeitTeamId: z.string().min(1).max(120).nullable(),
    }),
  }),
  z.object({
    action: z.literal("link_team_player"),
    payload: z.object({
      teamId: z.string().min(1).max(120),
      slot: z.enum(["player_1", "player_2"]),
    }),
  }),
]);

interface SnapshotRow {
  id: string;
  revision: number;
  state_json: unknown;
  last_event_json: unknown;
  updated_at: string;
}

export async function GET(): Promise<NextResponse> {
  if (!isSupabaseRealtimeConfigured()) {
    return NextResponse.json(
      {
        mode: "local_fallback",
        revision: 0,
        state: null,
        lastEvent: null,
      },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      },
    );
  }

  try {
    const row = await readSnapshotRowResilient(SNAPSHOT_ID);

    if (row === null) {
      const seeded = createDefaultUnifiedTournamentState();
      await writeSnapshotRowResilient({
        id: SNAPSHOT_ID,
        revision: 1,
        state_json: seeded,
        last_event_json: null,
        updated_at: new Date().toISOString(),
      });
      return NextResponse.json(
        {
          mode: "supabase",
          revision: 1,
          state: seeded,
          lastEvent: null,
        },
        {
          status: 200,
          headers: { "Cache-Control": "no-store" },
        },
      );
    }

    if (!isValidUnifiedTournamentState(row.state_json)) {
      return NextResponse.json(
        {
          mode: "supabase",
          revision: row.revision,
          state: null,
          lastEvent: null,
        },
        {
          status: 200,
          headers: { "Cache-Control": "no-store" },
        },
      );
    }

    const typedState = row.state_json as UnifiedTournamentState;
    const isAutoSeededExcelTest =
      typedState.tournament.id === "tournoi-excel-2026" ||
      (typedState.tournament.id === "tournoi-excel-huitiemes-2026" &&
        typedState.tournament.eventDate !== "2026-11-30-manual");

    if (isAutoSeededExcelTest) {
      const cleanZero = createDefaultUnifiedTournamentState();
      const nextRev = (Number(row.revision) || 0) + 1;
      await writeSnapshotRowResilient({
        id: SNAPSHOT_ID,
        revision: nextRev,
        state_json: cleanZero,
        last_event_json: null,
        updated_at: new Date().toISOString(),
      });
      return NextResponse.json(
        {
          mode: "supabase",
          revision: nextRev,
          state: cleanZero,
          lastEvent: null,
        },
        {
          status: 200,
          headers: { "Cache-Control": "no-store" },
        },
      );
    }

    const normalizedState = normalizeUploadedExcelTournamentState(typedState);

    return NextResponse.json(
      {
        mode: "supabase",
        revision: row.revision,
        state: normalizedState,
        lastEvent: row.last_event_json ?? null,
      },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      },
    );
  } catch {
    return NextResponse.json(
      {
        mode: "local_fallback",
        revision: 0,
        state: null,
        lastEvent: null,
      },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      },
    );
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    assertTrustedMutationOrigin(request);

    const rateDecision = await checkServerRateLimit({
      bucketKey: getHashedRequestClientKey(request, "tournament_state_sync"),
      maxAttempts: 90,
      windowSeconds: 60,
      blockSeconds: 30,
    });
    if (!rateDecision.allowed) {
      return NextResponse.json(
        {
          error: "Trop de requêtes de synchronisation. Patientez quelques secondes.",
        },
        {
          status: 429,
          headers: {
            "Retry-After": String(rateDecision.retryAfterSeconds),
          },
        },
      );
    }

    if (!isSupabaseRealtimeConfigured()) {
      return NextResponse.json(
        { mode: "local_fallback", synced: false },
        { status: 200 },
      );
    }

    const rawText = await request.text();
    if (rawText.length > MAX_SNAPSHOT_BYTES) {
      return NextResponse.json(
        { error: "Payload de synchronisation trop volumineux." },
        { status: 413 },
      );
    }

    let rawJson: unknown = null;
    try {
      rawJson = JSON.parse(rawText);
    } catch {
      return NextResponse.json(
        { error: "JSON invalide." },
        { status: 400 },
      );
    }

    const parsed = syncActionSchema.safeParse(rawJson);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Action de synchronisation non valide." },
        { status: 400 },
      );
    }

    const body = parsed.data;
    const adminClient = createSupabaseAdminClient();

    if (
      body.action === "admin_replace_state" ||
      body.action === "admin_force_update_match" ||
      body.action === "broadcast_special_event"
    ) {
      await requireAdmin();
    }

    const optionalAuth = await getOptionalAuthenticatedProfile();
    const isAdminActor =
      optionalAuth !== null && optionalAuth.profile.role === "admin";
    const clubAccountSession = await getClubAccountFromCookie();
    const tableScorerCookie = await getTableScorerFromCookie();

    return await runSerializedSnapshotWrite(async () => {
      const existingRow = await readSnapshotRowResilient(SNAPSHOT_ID);
      let currentRevision = 0;
      let baseState: UnifiedTournamentState =
        createDefaultUnifiedTournamentState();
      let currentLastEvent: unknown = null;

      if (existingRow !== null) {
        const parsedRev = Number(existingRow.revision);
        if (Number.isFinite(parsedRev) && parsedRev >= 0) {
          currentRevision = parsedRev;
        }
        currentLastEvent = existingRow.last_event_json ?? null;
        if (isValidUnifiedTournamentState(existingRow.state_json)) {
          baseState = existingRow.state_json;
        }
      }

      // Verification serveur anti-troll (compte joueur a la table OU cookie marqueur signe)
      let protectedMatchId: string | null = null;
      if (
        body.action === "record_deal" ||
        body.action === "edit_deal" ||
        body.action === "record_direct_score" ||
        body.action === "broadcast_announcement"
      ) {
        protectedMatchId = body.payload.matchId;
      } else if (
        body.action === "submit_alert" &&
        body.payload.applyImmediateForfeit
      ) {
        protectedMatchId = body.payload.matchId;
      }

      if (protectedMatchId !== null && !isAdminActor) {
        const targetMatch = baseState.matches.find(
          (m) => m.id === protectedMatchId,
        );
        if (targetMatch !== undefined) {
          const teamA = findUnifiedTeam(baseState.teams, targetMatch.teamAId);
          const teamB = findUnifiedTeam(baseState.teams, targetMatch.teamBId);
          const tablePlayers: string[] = [];
          if (teamA !== null) {
            tablePlayers.push(teamA.player1Name, teamA.player2Name);
            if (teamA.player1LinkedAccount !== null) {
              tablePlayers.push(teamA.player1LinkedAccount);
            }
            if (teamA.player2LinkedAccount !== null) {
              tablePlayers.push(teamA.player2LinkedAccount);
            }
          }
          if (teamB !== null) {
            tablePlayers.push(teamB.player1Name, teamB.player2Name);
            if (teamB.player1LinkedAccount !== null) {
              tablePlayers.push(teamB.player1LinkedAccount);
            }
            if (teamB.player2LinkedAccount !== null) {
              tablePlayers.push(teamB.player2LinkedAccount);
            }
          }

          let accountAtTable = false;
          if (clubAccountSession !== null) {
            accountAtTable = doesClubAccountPlayAtTable({
              accountPseudo: clubAccountSession.pseudo,
              accountFirstName: clubAccountSession.firstName,
              tablePlayerNames: tablePlayers,
            });
          }

          let activeLockHolderId: string | null = null;
          let activeLockVersion = 1;
          try {
            const { data: lockRow } = await adminClient
              .from("table_scorer_locks")
              .select("holder_id, lock_version")
              .eq("match_id", protectedMatchId)
              .maybeSingle();

            if (lockRow !== null) {
              const typedLock = lockRow as {
                holder_id?: string;
                lock_version?: number;
              };
              if (
                typeof typedLock.holder_id === "string" &&
                typedLock.holder_id !== "__released__"
              ) {
                activeLockHolderId = typedLock.holder_id;
              }
              if (typeof typedLock.lock_version === "number") {
                activeLockVersion = typedLock.lock_version;
              }
            }
          } catch {
            // Table table_scorer_locks optionnelle
          }

          const scorerDecision = evaluateTableScorerAccess({
            isAdmin: false,
            accountPlayingAtTable: accountAtTable,
            matchId: protectedMatchId,
            cookieMatchId: tableScorerCookie?.matchId ?? null,
            cookieHolderId: tableScorerCookie?.holderId ?? null,
            cookieLockVersion: tableScorerCookie?.lockVersion ?? null,
            activeLockHolderId,
            activeLockVersion,
          });

          if (!scorerDecision.canEdit) {
            return NextResponse.json(
              { error: scorerDecision.reason },
              { status: 403 },
            );
          }
        }
      }

      let nextState = baseState;
      let nextEvent: unknown = currentLastEvent;

      if (body.action === "admin_replace_state") {
        if (!isValidUnifiedTournamentState(body.payload.state)) {
          return NextResponse.json(
            { error: "État tournoi administrateur invalide." },
            { status: 400 },
          );
        }
        nextState = {
          ...body.payload.state,
          updatedAt: new Date().toISOString(),
        };
        if (
          body.payload.popupEvent !== undefined &&
          body.payload.popupEvent !== null
        ) {
          nextEvent = body.payload.popupEvent;
        }
      } else if (body.action === "admin_force_update_match") {
        const outcome = applyAdminForceUpdateMatchReducer(
          baseState,
          body.payload,
        );
        nextState = outcome.nextState;
        if (outcome.popupEvent !== null) {
          nextEvent = outcome.popupEvent;
        }
      } else if (body.action === "broadcast_special_event") {
        let phase: "announced" | "passed" | "failed" = "announced";
        if (body.payload.specialKind === "elimination") {
          phase = "failed";
        } else if (
          body.payload.specialKind === "champion" ||
          body.payload.specialKind === "almost_there"
        ) {
          phase = "passed";
        }
        nextEvent = {
          id: `special-${body.payload.specialKind}-${Date.now()}`,
          specialKind: body.payload.specialKind,
          table_number: body.payload.tableNumber,
          team_name_snapshot: body.payload.teamName,
          opponentName: body.payload.opponentName,
          announcement_type: "coinche",
          phase,
          points_awarded: body.payload.pointsAwarded,
          customHeadline: body.payload.customHeadline,
          customBadge: body.payload.customBadge,
          contractNote: body.payload.contractNote,
          created_at: new Date().toISOString(),
        };
      } else if (body.action === "record_deal") {
        const outcome = applyRecordDealReducer(baseState, {
          ...body.payload,
          bypassLock: isAdminActor,
        });
        nextState = outcome.nextState;
        if (outcome.popupEvent !== null) {
          nextEvent = outcome.popupEvent;
        }
      } else if (body.action === "edit_deal") {
        const outcome = applyEditDealReducer(baseState, {
          ...body.payload,
          bypassLock: isAdminActor,
        });
        nextState = outcome.nextState;
      } else if (body.action === "record_direct_score") {
        const outcome = applyDirectFinalScoreReducer(baseState, {
          ...body.payload,
          bypassLock: isAdminActor,
        });
        nextState = outcome.nextState;
        if (outcome.popupEvent !== null) {
          nextEvent = outcome.popupEvent;
        }
      } else if (body.action === "submit_alert") {
        const outcome = applyTableAlertReducer(baseState, body.payload);
        nextState = outcome.nextState;
      } else if (body.action === "broadcast_announcement") {
        const outcome = applyLiveAnnouncementReducer(baseState, body.payload);
        nextState = outcome.nextState;
        if (outcome.popupEvent !== null) {
          nextEvent = outcome.popupEvent;
        }
      } else if (body.action === "link_team_player") {
        if (clubAccountSession === null && !isAdminActor) {
          return NextResponse.json(
            {
              error:
                "Connectez-vous à votre compte Coinch'Eirb pour associer votre nom.",
            },
            { status: 401 },
          );
        }
        let accountPseudo = "Admin";
        if (clubAccountSession !== null) {
          accountPseudo = clubAccountSession.pseudo;
        }
        const targetTeam = baseState.teams.find(
          (t) => t.id === body.payload.teamId,
        );
        if (targetTeam === undefined) {
          return NextResponse.json(
            { error: "Binôme introuvable dans le tournoi actuel." },
            { status: 404 },
          );
        }
        let existingLinked = targetTeam.player1LinkedAccount;
        if (body.payload.slot === "player_2") {
          existingLinked = targetTeam.player2LinkedAccount;
        }
        if (
          existingLinked !== null &&
          existingLinked !== accountPseudo &&
          !isAdminActor
        ) {
          return NextResponse.json(
            {
              error: `Ce joueur est déjà associé au compte @${existingLinked}.`,
            },
            { status: 409 },
          );
        }
        nextState = {
          ...baseState,
          teams: baseState.teams.map((t) => {
            if (t.id !== body.payload.teamId) {
              return t;
            }
            if (body.payload.slot === "player_1") {
              return { ...t, player1LinkedAccount: accountPseudo };
            }
            return { ...t, player2LinkedAccount: accountPseudo };
          }),
          updatedAt: new Date().toISOString(),
        };
      }

      const nextRevision = currentRevision + 1;

      await writeSnapshotRowResilient({
        id: SNAPSHOT_ID,
        revision: nextRevision,
        state_json: nextState,
        last_event_json: nextEvent,
        updated_at: new Date().toISOString(),
      });

      return NextResponse.json(
        {
          mode: "supabase",
          synced: true,
          revision: nextRevision,
          state: nextState,
          lastEvent: nextEvent,
        },
        { status: 200 },
      );
    });
  } catch (error) {
    if (error instanceof ReducerLockError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode },
      );
    }
    if (error instanceof AuthGuardError) {
      return buildSafeErrorResponse(error);
    }
    return buildSafeErrorResponse(error);
  }
}
