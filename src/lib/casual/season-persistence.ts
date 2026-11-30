import "server-only";
import {
  readSnapshotRowResilient,
  writeSnapshotRowResilient,
} from "@/lib/supabase/vault-fallback";
import type {
  CasualGameRecord,
  SchoolPlayerDirectoryEntry,
} from "@/lib/casual/casual-store";
import type { CommunityMemeItem } from "@/lib/memes/meme-bank";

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

export interface SiteFeedbackIdeaRecord {
  id: string;
  authorLabel: string;
  message: string;
  createdAt: string;
}

export interface PlayerWarningRecord {
  id: string;
  targetPlayerKey: string;
  targetDisplayName: string;
  kind: "cheat_warning" | "false_report_warning" | "penalty_notice";
  title: string;
  message: string;
  createdAt: string;
}

export interface PersistedSeasonState {
  directory: SchoolPlayerDirectoryEntry[];
  games: CasualGameRecord[];
  archivedTournaments: ArchivedTournamentRecord[];
  adjustments: AdminPlayerAdjustmentRecord[];
  feedbackIdeas?: SiteFeedbackIdeaRecord[];
  communityMemes?: CommunityMemeItem[];
  playerWarnings?: PlayerWarningRecord[];
  resetAt?: string;
}

const serverDirectoryByKey = new Map<string, SchoolPlayerDirectoryEntry>();
const serverCasualGamesById = new Map<string, CasualGameRecord>();
const serverArchivedTournaments = new Map<string, ArchivedTournamentRecord>();
const serverAdjustmentsByKey = new Map<string, AdminPlayerAdjustmentRecord>();
const serverFeedbackIdeasById = new Map<string, SiteFeedbackIdeaRecord>();
const serverCommunityMemesById = new Map<string, CommunityMemeItem>();
const serverPlayerWarningsById = new Map<string, PlayerWarningRecord>();
let serverLastResetAt = "2026-11-30T00:00:00.000Z";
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
  try {
    const data = await readSnapshotRowResilient(SEASON_SNAPSHOT_ID);
    if (data !== null) {
      const raw = data.state_json as Partial<PersistedSeasonState> | undefined;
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
        serverFeedbackIdeasById.clear();
        if (Array.isArray(raw.feedbackIdeas)) {
          for (const fb of raw.feedbackIdeas) {
            if (fb && typeof fb.id === "string") {
              serverFeedbackIdeasById.set(fb.id, fb);
            }
          }
        }
        serverCommunityMemesById.clear();
        if (Array.isArray(raw.communityMemes)) {
          for (const meme of raw.communityMemes) {
            if (meme && typeof meme.id === "string") {
              serverCommunityMemesById.set(meme.id, meme);
            }
          }
        }
        serverPlayerWarningsById.clear();
        if (Array.isArray(raw.playerWarnings)) {
          for (const warn of raw.playerWarnings) {
            if (warn && typeof warn.id === "string") {
              serverPlayerWarningsById.set(warn.id, warn);
            }
          }
        }
        if (typeof raw.resetAt === "string" && raw.resetAt.length > 0) {
          serverLastResetAt = raw.resetAt;
        }
        hydratedFromSupabase = true;
      }
    }
  } catch {
    // Fallback memoire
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
    feedbackIdeas: Array.from(serverFeedbackIdeasById.values()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    ),
    communityMemes: Array.from(serverCommunityMemesById.values()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    ),
    playerWarnings: Array.from(serverPlayerWarningsById.values()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    ),
    resetAt: serverLastResetAt,
  };
}

export async function savePersistedSeasonState(
  updater: (maps: {
    directory: Map<string, SchoolPlayerDirectoryEntry>;
    games: Map<string, CasualGameRecord>;
    archivedTournaments: Map<string, ArchivedTournamentRecord>;
    adjustments: Map<string, AdminPlayerAdjustmentRecord>;
    feedbackIdeas: Map<string, SiteFeedbackIdeaRecord>;
    communityMemes: Map<string, CommunityMemeItem>;
    playerWarnings: Map<string, PlayerWarningRecord>;
    markAdminPurge: () => void;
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
    feedbackIdeas: serverFeedbackIdeasById,
    communityMemes: serverCommunityMemesById,
    playerWarnings: serverPlayerWarningsById,
    markAdminPurge: () => {
      serverLastResetAt = new Date().toISOString();
    },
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
    feedbackIdeas: Array.from(serverFeedbackIdeasById.values()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    ),
    communityMemes: Array.from(serverCommunityMemesById.values()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    ),
    playerWarnings: Array.from(serverPlayerWarningsById.values()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    ),
    resetAt: serverLastResetAt,
  };

  await writeSnapshotRowResilient({
    id: SEASON_SNAPSHOT_ID,
    revision: Date.now(),
    state_json: snapshot,
    last_event_json: null,
    updated_at: new Date().toISOString(),
  });

  return snapshot;
}
