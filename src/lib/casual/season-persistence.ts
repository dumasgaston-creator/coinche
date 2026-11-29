import "server-only";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type {
  CasualGameRecord,
  SchoolPlayerDirectoryEntry,
} from "@/lib/casual/casual-store";

import type { UnifiedTournamentState } from "@/lib/tournament/live-store-types";

const SEASON_SNAPSHOT_ID = "casual-annual-season";

export interface ArchivedTournamentRecord {
  id: string;
  title: string;
  monthLabel: string;
  eventDateLabel: string;
  posterUrl?: string;
  winnerPairLabel: string;
  finalistPairLabel: string;
  totalTeams: number;
  totalDealsPlayed: number;
  standings: Array<{
    rank: number;
    pairLabel: string;
    pointsScored: number;
    matchesWon: number;
    matchesLost: number;
    stageLabel: string;
  }>;
  snapshotState?: UnifiedTournamentState;
  archivedAt: string;
}

export interface AdminPlayerAdjustmentRecord {
  playerKey: string;
  displayName: string;
  bonusPoints: number;
  bonusWins: number;
  bonusLosses: number;
  note: string;
  updatedAt: string;
}

export interface PersistedSeasonState {
  directory: SchoolPlayerDirectoryEntry[];
  games: CasualGameRecord[];
  archivedTournaments: ArchivedTournamentRecord[];
  adjustments: AdminPlayerAdjustmentRecord[];
}

const serverDirectoryByKey = new Map<string, SchoolPlayerDirectoryEntry>();
const serverCasualGamesById = new Map<string, CasualGameRecord>();
const serverArchivedTournaments = new Map<string, ArchivedTournamentRecord>();
const serverAdjustmentsByKey = new Map<string, AdminPlayerAdjustmentRecord>();
let hydratedFromSupabase = false;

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

export async function loadPersistedSeasonState(): Promise<PersistedSeasonState> {
  if (isSupabaseConfigured()) {
    try {
      const adminClient = createSupabaseAdminClient();
      const { data, error } = await adminClient
        .from("tournament_live_snapshots")
        .select("state_json")
        .eq("id", SEASON_SNAPSHOT_ID)
        .maybeSingle();

      if (error === null && data !== null) {
        const raw = (data as { state_json?: unknown }).state_json as
          | Partial<PersistedSeasonState>
          | undefined;
        if (raw !== undefined && raw !== null) {
          serverDirectoryByKey.clear();
          serverCasualGamesById.clear();
          serverArchivedTournaments.clear();
          serverAdjustmentsByKey.clear();

          if (Array.isArray(raw.directory)) {
            for (const entry of raw.directory) {
              if (entry && typeof entry.normalizedKey === "string") {
                serverDirectoryByKey.set(entry.normalizedKey, entry);
              }
            }
          }
          if (Array.isArray(raw.games)) {
            for (const g of raw.games) {
              if (g && typeof g.id === "string") {
                serverCasualGamesById.set(g.id, g);
              }
            }
          }
          if (Array.isArray(raw.archivedTournaments)) {
            for (const t of raw.archivedTournaments) {
              if (t && typeof t.id === "string") {
                serverArchivedTournaments.set(t.id, t);
              }
            }
          }
          if (Array.isArray(raw.adjustments)) {
            for (const adj of raw.adjustments) {
              if (adj && typeof adj.playerKey === "string") {
                serverAdjustmentsByKey.set(adj.playerKey, adj);
              }
            }
          }
          hydratedFromSupabase = true;
        }
      }
    } catch {
      // Fallback memoire
    }
  }

  return {
    directory: Array.from(serverDirectoryByKey.values()),
    games: Array.from(serverCasualGamesById.values()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    ),
    archivedTournaments: Array.from(serverArchivedTournaments.values()).sort(
      (a, b) => b.archivedAt.localeCompare(a.archivedAt),
    ),
    adjustments: Array.from(serverAdjustmentsByKey.values()),
  };
}

export async function savePersistedSeasonState(
  updater: (maps: {
    directory: Map<string, SchoolPlayerDirectoryEntry>;
    games: Map<string, CasualGameRecord>;
    archivedTournaments: Map<string, ArchivedTournamentRecord>;
    adjustments: Map<string, AdminPlayerAdjustmentRecord>;
  }) => void,
): Promise<PersistedSeasonState> {
  if (!hydratedFromSupabase) {
    await loadPersistedSeasonState();
  }

  updater({
    directory: serverDirectoryByKey,
    games: serverCasualGamesById,
    archivedTournaments: serverArchivedTournaments,
    adjustments: serverAdjustmentsByKey,
  });

  const snapshot: PersistedSeasonState = {
    directory: Array.from(serverDirectoryByKey.values()),
    games: Array.from(serverCasualGamesById.values()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    ),
    archivedTournaments: Array.from(serverArchivedTournaments.values()).sort(
      (a, b) => b.archivedAt.localeCompare(a.archivedAt),
    ),
    adjustments: Array.from(serverAdjustmentsByKey.values()),
  };

  if (isSupabaseConfigured()) {
    try {
      const adminClient = createSupabaseAdminClient();
      await adminClient.from("tournament_live_snapshots").upsert(
        {
          id: SEASON_SNAPSHOT_ID,
          revision: Date.now(),
          state_json: snapshot,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "id" },
      );
    } catch (err) {
      console.error("[casual-sync] Erreur sauvegarde Supabase:", err);
    }
  }

  return snapshot;
}
