import "server-only";
import {
  readSnapshotRowResilient,
  writeSnapshotRowResilient,
} from "@/lib/supabase/vault-fallback";
import type {
  CasualGameRecord,
  SchoolPlayerDirectoryEntry,
} from "@/lib/casual/casual-store";
import {
  BUILTIN_PLAYER_ALIASES,
} from "@/lib/casual/player-aliases";
import type { CommunityMemeItem } from "@/lib/memes/meme-bank";
import { normalizeComparisonKey } from "@/lib/security/sanitize";

import type { UnifiedTournamentState } from "@/lib/tournament/live-store-types";
import { normalizeUploadedExcelTournamentState } from "@/lib/tournament/excel-test-tournament";
import {
  SANTA_COINCHE_ARCHIVED_TOURNAMENT,
  SANTA_COINCHE_ARCHIVE_ID,
} from "@/lib/tournament/santa-coinche-archive";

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

export type PlayerPromoLevel = "1A" | "2A" | "3A+";

export interface PersistedSeasonState {
  directory: SchoolPlayerDirectoryEntry[];
  games: CasualGameRecord[];
  archivedTournaments: ArchivedTournamentRecord[];
  adjustments: AdminPlayerAdjustmentRecord[];
  playerAliases?: Record<string, string>;
  playerPromos?: Record<string, PlayerPromoLevel>;
  feedbackIdeas?: SiteFeedbackIdeaRecord[];
  communityMemes?: CommunityMemeItem[];
  playerWarnings?: PlayerWarningRecord[];
  resetAt?: string;
}

const serverDirectoryByKey = new Map<string, SchoolPlayerDirectoryEntry>();
const serverCasualGamesById = new Map<string, CasualGameRecord>();
const serverArchivedTournaments = new Map<string, ArchivedTournamentRecord>();
const serverAdjustmentsByKey = new Map<string, AdminPlayerAdjustmentRecord>();
const serverPlayerAliasesByKey = new Map<string, string>();
const serverPlayerPromosByKey = new Map<string, PlayerPromoLevel>();
const serverFeedbackIdeasById = new Map<string, SiteFeedbackIdeaRecord>();
const serverCommunityMemesById = new Map<string, CommunityMemeItem>();
const serverPlayerWarningsById = new Map<string, PlayerWarningRecord>();
let serverLastResetAt = "2026-11-30T00:00:00.000Z";
let seasonMutationChain: Promise<unknown> = Promise.resolve();

function buildAliasObject(): Record<string, string> {
  const obj: Record<string, string> = {};
  for (const [k, v] of serverPlayerAliasesByKey.entries()) {
    obj[k] = v;
  }
  return obj;
}

function buildPromoObject(): Record<string, PlayerPromoLevel> {
  const obj: Record<string, PlayerPromoLevel> = {};
  for (const [k, v] of serverPlayerPromosByKey.entries()) {
    obj[k] = v;
  }
  return obj;
}

// Lie les noms connus (builtin + playerAliases) dans les archives deja stockees
function applyKnownAliasesToArchivedTournament(
  arch: ArchivedTournamentRecord,
  aliases: Readonly<Record<string, string>>,
): ArchivedTournamentRecord {
  const snap = arch.snapshotState;
  if (snap === undefined || snap === null || !Array.isArray(snap.teams)) {
    return arch;
  }
  const combined: Record<string, string> = { ...BUILTIN_PLAYER_ALIASES };
  for (const [k, v] of Object.entries(aliases)) {
    if (v.trim().length > 0) {
      combined[normalizeComparisonKey(k)] = v;
    }
  }

  let changed = false;
  const nextTeams = snap.teams.map((team) => {
    let p1Linked = team.player1LinkedAccount;
    let p2Linked = team.player2LinkedAccount;
    const p1Key = normalizeComparisonKey(team.player1Name);
    const p2Key = normalizeComparisonKey(team.player2Name);

    if (
      (p1Linked === null || p1Linked === undefined || p1Linked.trim().length === 0) &&
      combined[p1Key] !== undefined
    ) {
      p1Linked = combined[p1Key] ?? null;
      changed = true;
    }
    if (
      (p2Linked === null || p2Linked === undefined || p2Linked.trim().length === 0) &&
      combined[p2Key] !== undefined
    ) {
      p2Linked = combined[p2Key] ?? null;
      changed = true;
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

  if (!changed) {
    return arch;
  }
  return {
    ...arch,
    snapshotState: {
      ...snap,
      teams: nextTeams,
    },
  };
}

function runSerializedSeasonMutation<T>(task: () => Promise<T>): Promise<T> {
  const next = seasonMutationChain.then(task, task);
  seasonMutationChain = next.catch(() => undefined);
  return next;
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
        serverPlayerAliasesByKey.clear();
        serverPlayerPromosByKey.clear();

        if (raw.playerAliases !== undefined && raw.playerAliases !== null) {
          for (const [k, v] of Object.entries(raw.playerAliases)) {
            if (typeof v === "string" && v.trim().length > 0) {
              serverPlayerAliasesByKey.set(normalizeComparisonKey(k), v.trim());
            }
          }
        }
        if (raw.playerPromos !== undefined && raw.playerPromos !== null) {
          for (const [k, v] of Object.entries(raw.playerPromos)) {
            if (v === "1A" || v === "2A" || v === "3A+") {
              serverPlayerPromosByKey.set(normalizeComparisonKey(k), v);
            }
          }
        }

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
              let normalizedArch = t;
              if (
                t.snapshotState !== undefined &&
                t.snapshotState !== null
              ) {
                const patchedSnap = normalizeUploadedExcelTournamentState(
                  t.snapshotState,
                );
                if (patchedSnap !== t.snapshotState) {
                  normalizedArch = {
                    ...t,
                    winnerPairLabel: "Mathis / Showshow",
                    finalistPairLabel: "Maxence / Ghezzouz",
                    snapshotState: patchedSnap,
                  };
                }
              }
              serverArchivedTournaments.set(normalizedArch.id, normalizedArch);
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
      }
    }
  } catch {
    // Fallback memoire
  }

  // Garantit que le tournoi Santa Coinche cloture figure dans l'historique annuel
  if (!serverArchivedTournaments.has(SANTA_COINCHE_ARCHIVE_ID)) {
    serverArchivedTournaments.set(
      SANTA_COINCHE_ARCHIVE_ID,
      SANTA_COINCHE_ARCHIVED_TOURNAMENT,
    );
  }

  const aliasObj = buildAliasObject();
  const patchedArchives: ArchivedTournamentRecord[] = [];
  for (const [archId, arch] of serverArchivedTournaments.entries()) {
    const patched = applyKnownAliasesToArchivedTournament(arch, aliasObj);
    if (patched !== arch) {
      serverArchivedTournaments.set(archId, patched);
    }
    patchedArchives.push(patched);
  }

  return {
    directory: Array.from(serverDirectoryByKey.values()),
    games: Array.from(serverCasualGamesById.values()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    ),
    archivedTournaments: patchedArchives.sort((a, b) =>
      b.archivedAt.localeCompare(a.archivedAt),
    ),
    adjustments: Array.from(serverAdjustmentsByKey.values()),
    playerAliases: aliasObj,
    playerPromos: buildPromoObject(),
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
    playerAliases: Map<string, string>;
    playerPromos: Map<string, PlayerPromoLevel>;
    feedbackIdeas: Map<string, SiteFeedbackIdeaRecord>;
    communityMemes: Map<string, CommunityMemeItem>;
    playerWarnings: Map<string, PlayerWarningRecord>;
    markAdminPurge: () => void;
  }) => void,
): Promise<PersistedSeasonState> {
  return runSerializedSeasonMutation(async () => {
    // Recharge toujours le dernier snapshot distant avant d'appliquer la mutation
    // pour ne jamais travailler sur un cache memoire perime entre /api/casual/sync et /api/admin/manage.
    await loadPersistedSeasonState();

    updater({
      directory: serverDirectoryByKey,
      games: serverCasualGamesById,
      archivedTournaments: serverArchivedTournaments,
      adjustments: serverAdjustmentsByKey,
      playerAliases: serverPlayerAliasesByKey,
      playerPromos: serverPlayerPromosByKey,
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
      playerAliases: buildAliasObject(),
      playerPromos: buildPromoObject(),
      feedbackIdeas: Array.from(serverFeedbackIdeasById.values()).sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt),
      ),
      communityMemes: Array.from(serverCommunityMemesById.values()).sort(
        (a, b) => b.createdAt.localeCompare(a.createdAt),
      ),
      playerWarnings: Array.from(serverPlayerWarningsById.values()).sort(
        (a, b) => b.createdAt.localeCompare(a.createdAt),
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
  });
}
