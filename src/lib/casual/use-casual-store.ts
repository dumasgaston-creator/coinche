"use client";

import { useEffect, useState } from "react";
import {
  CASUAL_BROADCAST_CHANNEL,
  CASUAL_LOCAL_EVENT,
  CASUAL_STORE_KEY,
  PLAYER_DIRECTORY_STORE_KEY,
  createDefaultCasualGames,
  mergeRemoteCasualGameWithLocal,
  pushCasualGameToServer,
  readCasualGames,
  readPlayerDirectory,
  type CasualGameRecord,
  type SchoolPlayerDirectoryEntry,
} from "@/lib/casual/casual-store";
import {
  MEME_BANK_LOCAL_EVENT,
  MEME_BANK_STORAGE_KEY,
  readMemeBankState,
  type CommunityMemeItem,
  type MemeBankState,
} from "@/lib/memes/meme-bank";
import {
  OFFLINE_MODE_EVENT,
  isNetworkSyncDisabled,
} from "@/lib/offline/offline-mode";

import type { UnifiedTournamentState } from "@/lib/tournament/live-store-types";
import type { PlayerPromoLevel } from "@/lib/casual/season-persistence";

export interface ArchivedTournamentItem {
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

export interface PlayerAdjustmentItem {
  playerKey: string;
  displayName: string;
  bonusPoints: number;
  bonusWins: number;
  bonusLosses: number;
  note: string;
  updatedAt: string;
}

export interface PlayerWarningItem {
  id: string;
  targetPlayerKey: string;
  targetDisplayName: string;
  kind: "cheat_warning" | "false_report_warning" | "penalty_notice";
  title: string;
  message: string;
  createdAt: string;
}

interface SharedCasualSnapshot {
  games: CasualGameRecord[];
  directory: SchoolPlayerDirectoryEntry[];
  archivedTournaments: ArchivedTournamentItem[];
  adjustments: PlayerAdjustmentItem[];
  playerAliases: Record<string, string>;
  playerPromos: Record<string, PlayerPromoLevel>;
  playerWarnings: PlayerWarningItem[];
}

// Coordinateur unique partage par tous les composants (evite les doubles requetes et economise la batterie)
let activeSubscribers = 0;
let sharedPollTimer: number | null = null;
let sharedChannel: BroadcastChannel | null = null;
let syncInFlight: Promise<void> | null = null;
let lastSyncTimestampMs = 0;
let listenersAttached = false;

const sharedState: SharedCasualSnapshot = {
  games: createDefaultCasualGames(),
  directory: [],
  archivedTournaments: [],
  adjustments: [],
  playerAliases: {},
  playerPromos: {},
  playerWarnings: [],
};

const subscriberCallbacks = new Set<() => void>();

function notifyAllSubscribers(): void {
  for (const cb of subscriberCallbacks) {
    cb();
  }
}

function refreshSharedLocalOnly(): void {
  sharedState.games = readCasualGames();
  sharedState.directory = readPlayerDirectory();
  notifyAllSubscribers();
}

export function refreshCasualSyncNow(): void {
  syncFromServerShared(true);
}

function syncFromServerShared(force: boolean): void {
  if (typeof window === "undefined" || isNetworkSyncDisabled()) {
    return;
  }
  const now = Date.now();
  if (!force && now - lastSyncTimestampMs < 10_000) {
    return;
  }
  if (syncInFlight !== null) {
    return;
  }

  lastSyncTimestampMs = now;
  syncInFlight = fetch("/api/casual/sync", { method: "GET", cache: "no-store" })
    .then(async (res) => {
      if (!res.ok || isNetworkSyncDisabled()) {
        return;
      }
      const payload = (await res.json().catch(() => null)) as {
        directory?: SchoolPlayerDirectoryEntry[];
        games?: CasualGameRecord[];
        archivedTournaments?: ArchivedTournamentItem[];
        adjustments?: PlayerAdjustmentItem[];
        playerAliases?: Record<string, string>;
        playerPromos?: Record<string, PlayerPromoLevel>;
        playerWarnings?: PlayerWarningItem[];
        communityMemes?: CommunityMemeItem[];
        resetAt?: string;
      } | null;
      if (payload === null || isNetworkSyncDisabled()) {
        return;
      }

      const LAST_RESET_KEY = "coincheirb-season-reset-at";
      const localResetAt = window.localStorage.getItem(LAST_RESET_KEY) ?? "";
      const remoteResetAt = payload.resetAt ?? "";

      // Ignore un GET en vol plus ancien que la derniere validation/purge Admin deja appliquee localement
      if (
        localResetAt.length > 0 &&
        remoteResetAt.length > 0 &&
        remoteResetAt < localResetAt
      ) {
        return;
      }

      const adminPurged =
        remoteResetAt.length > 0 && remoteResetAt > localResetAt;

      if (adminPurged) {
        window.localStorage.setItem(LAST_RESET_KEY, remoteResetAt);
        const localOnlyGames = readCasualGames().filter(
          (g) => g.localOnly === true,
        );
        const cleanDir = payload.directory ?? [];
        const cleanGames = [...localOnlyGames, ...(payload.games ?? [])].sort(
          (a, b) => b.createdAt.localeCompare(a.createdAt),
        );
        window.localStorage.setItem(
          PLAYER_DIRECTORY_STORE_KEY,
          JSON.stringify(cleanDir),
        );
        window.localStorage.setItem(
          CASUAL_STORE_KEY,
          JSON.stringify(cleanGames),
        );
        sharedState.directory = cleanDir;
        sharedState.games = cleanGames;
      } else {
        if (Array.isArray(payload.directory)) {
          const localDir = readPlayerDirectory();
          const remoteKeys = new Set(
            payload.directory.map((d) => d.normalizedKey),
          );
          const map = new Map<string, SchoolPlayerDirectoryEntry>();
          for (const item of localDir) {
            map.set(item.normalizedKey, item);
            if (!remoteKeys.has(item.normalizedKey)) {
              void fetch("/api/casual/sync", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  action: "upsert_player",
                  player: item,
                }),
              }).catch(() => {});
            }
          }
          for (const remoteItem of payload.directory) {
            map.set(remoteItem.normalizedKey, remoteItem);
          }
          const merged = Array.from(map.values());
          window.localStorage.setItem(
            PLAYER_DIRECTORY_STORE_KEY,
            JSON.stringify(merged),
          );
          sharedState.directory = merged;
        }
        if (Array.isArray(payload.games)) {
          const localGames = readCasualGames();
          const remoteGameIds = new Set(payload.games.map((g) => g.id));
          const mapG = new Map<string, CasualGameRecord>();
          for (const g of localGames) {
            mapG.set(g.id, g);
            if (!remoteGameIds.has(g.id) && g.localOnly !== true) {
              pushCasualGameToServer(g);
            }
          }
          for (const rg of payload.games) {
            const existingLocal = mapG.get(rg.id);
            if (existingLocal === undefined) {
              mapG.set(rg.id, rg);
            } else {
              const mergedResult = mergeRemoteCasualGameWithLocal(
                existingLocal,
                rg,
              );
              mapG.set(rg.id, mergedResult.chosen);
              if (mergedResult.shouldPushLocal) {
                pushCasualGameToServer(mergedResult.chosen);
              }
            }
          }
          const mergedG = Array.from(mapG.values()).sort((a, b) =>
            b.createdAt.localeCompare(a.createdAt),
          );
          window.localStorage.setItem(
            CASUAL_STORE_KEY,
            JSON.stringify(mergedG),
          );
          sharedState.games = mergedG;
        }
      }
      if (Array.isArray(payload.archivedTournaments)) {
        sharedState.archivedTournaments = payload.archivedTournaments;
      }
      if (Array.isArray(payload.adjustments)) {
        sharedState.adjustments = payload.adjustments;
      }
      if (payload.playerAliases !== undefined && payload.playerAliases !== null) {
        sharedState.playerAliases = payload.playerAliases;
      }
      if (payload.playerPromos !== undefined && payload.playerPromos !== null) {
        sharedState.playerPromos = payload.playerPromos;
      }
      if (Array.isArray(payload.playerWarnings)) {
        sharedState.playerWarnings = payload.playerWarnings;
      }
      // Reutilise la meme reponse pour rafraichir les memes sans requete en double
      if (Array.isArray(payload.communityMemes)) {
        try {
          const currentBank = readMemeBankState();
          const builtins = currentBank.items.filter((m) => m.isBuiltin);
          const remoteCommunity = payload.communityMemes.filter(
            (m) => m && typeof m.id === "string" && !m.isBuiltin,
          );
          const nextBank: MemeBankState = {
            moderationRequired: currentBank.moderationRequired,
            items: [...remoteCommunity, ...builtins],
          };
          window.localStorage.setItem(
            MEME_BANK_STORAGE_KEY,
            JSON.stringify(nextBank),
          );
          window.dispatchEvent(new CustomEvent(MEME_BANK_LOCAL_EVENT));
        } catch {
          // Ignore
        }
      }
      notifyAllSubscribers();
    })
    .catch(() => {})
    .finally(() => {
      syncInFlight = null;
    });
}

function stopBackgroundPolling(): void {
  if (sharedPollTimer !== null) {
    window.clearInterval(sharedPollTimer);
    sharedPollTimer = null;
  }
}

function startBackgroundPollingIfOnline(): void {
  if (typeof window === "undefined") {
    return;
  }
  stopBackgroundPolling();
  if (isNetworkSyncDisabled()) {
    return;
  }
  // 90s -> eco batterie tout en gardant un filet de secu
  sharedPollTimer = window.setInterval(() => {
    if (document.visibilityState === "visible" && !isNetworkSyncDisabled()) {
      syncFromServerShared(false);
    }
  }, 90_000);
}

const onSharedStorage = (e: StorageEvent) => {
  if (
    e.key === null ||
    e.key === CASUAL_STORE_KEY ||
    e.key === PLAYER_DIRECTORY_STORE_KEY
  ) {
    refreshSharedLocalOnly();
  }
};

const onSharedVisibilityChange = () => {
  if (document.visibilityState === "visible" && !isNetworkSyncDisabled()) {
    syncFromServerShared(false);
  }
};

const onSharedNetworkModeChange = () => {
  if (isNetworkSyncDisabled()) {
    stopBackgroundPolling();
  } else {
    startBackgroundPollingIfOnline();
    syncFromServerShared(true);
  }
};

function retainSharedCasualCoordinator(): void {
  activeSubscribers += 1;
  if (listenersAttached || typeof window === "undefined") {
    return;
  }
  listenersAttached = true;

  refreshSharedLocalOnly();
  window.addEventListener(CASUAL_LOCAL_EVENT, refreshSharedLocalOnly);
  window.addEventListener("storage", onSharedStorage);
  document.addEventListener("visibilitychange", onSharedVisibilityChange);
  window.addEventListener(OFFLINE_MODE_EVENT, onSharedNetworkModeChange);
  window.addEventListener("online", onSharedNetworkModeChange);
  window.addEventListener("offline", onSharedNetworkModeChange);

  if ("BroadcastChannel" in window) {
    try {
      sharedChannel = new BroadcastChannel(CASUAL_BROADCAST_CHANNEL);
      sharedChannel.onmessage = () => {
        refreshSharedLocalOnly();
      };
    } catch {
      sharedChannel = null;
    }
  }

  if (!isNetworkSyncDisabled()) {
    syncFromServerShared(false);
    startBackgroundPollingIfOnline();
  }
}

function releaseSharedCasualCoordinator(): void {
  activeSubscribers = Math.max(0, activeSubscribers - 1);
  if (activeSubscribers > 0 || !listenersAttached || typeof window === "undefined") {
    return;
  }
  listenersAttached = false;
  stopBackgroundPolling();
  window.removeEventListener(CASUAL_LOCAL_EVENT, refreshSharedLocalOnly);
  window.removeEventListener("storage", onSharedStorage);
  document.removeEventListener("visibilitychange", onSharedVisibilityChange);
  window.removeEventListener(OFFLINE_MODE_EVENT, onSharedNetworkModeChange);
  window.removeEventListener("online", onSharedNetworkModeChange);
  window.removeEventListener("offline", onSharedNetworkModeChange);
  if (sharedChannel !== null) {
    sharedChannel.close();
    sharedChannel = null;
  }
}

export function useCasualGamesStore(): {
  games: CasualGameRecord[];
  directory: SchoolPlayerDirectoryEntry[];
  archivedTournaments: ArchivedTournamentItem[];
  adjustments: PlayerAdjustmentItem[];
  playerAliases: Record<string, string>;
  playerPromos: Record<string, PlayerPromoLevel>;
  playerWarnings: PlayerWarningItem[];
  hydrated: boolean;
} {
  const [games, setGames] = useState<CasualGameRecord[]>(() =>
    createDefaultCasualGames(),
  );
  const [directory, setDirectory] = useState<SchoolPlayerDirectoryEntry[]>([]);
  const [archivedTournaments, setArchivedTournaments] = useState<
    ArchivedTournamentItem[]
  >([]);
  const [adjustments, setAdjustments] = useState<PlayerAdjustmentItem[]>([]);
  const [playerAliases, setPlayerAliases] = useState<Record<string, string>>(
    {},
  );
  const [playerPromos, setPlayerPromos] = useState<
    Record<string, PlayerPromoLevel>
  >({});
  const [playerWarnings, setPlayerWarnings] = useState<PlayerWarningItem[]>([]);
  const [hydrated, setHydrated] = useState<boolean>(false);

  useEffect(() => {
    const syncLocalState = () => {
      setGames(sharedState.games);
      setDirectory(sharedState.directory);
      setArchivedTournaments(sharedState.archivedTournaments);
      setAdjustments(sharedState.adjustments);
      setPlayerAliases(sharedState.playerAliases);
      setPlayerPromos(sharedState.playerPromos);
      setPlayerWarnings(sharedState.playerWarnings);
    };

    subscriberCallbacks.add(syncLocalState);
    retainSharedCasualCoordinator();
    syncLocalState();
    setHydrated(true);

    return () => {
      subscriberCallbacks.delete(syncLocalState);
      releaseSharedCasualCoordinator();
    };
  }, []);

  return {
    games,
    directory,
    archivedTournaments,
    adjustments,
    playerAliases,
    playerPromos,
    playerWarnings,
    hydrated,
  };
}
