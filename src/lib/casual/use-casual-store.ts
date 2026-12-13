"use client";

import { useEffect, useState } from "react";
import {
  CASUAL_BROADCAST_CHANNEL,
  CASUAL_LOCAL_EVENT,
  CASUAL_STORE_KEY,
  PLAYER_DIRECTORY_STORE_KEY,
  createDefaultCasualGames,
  readCasualGames,
  readPlayerDirectory,
  type CasualGameRecord,
  type SchoolPlayerDirectoryEntry,
} from "@/lib/casual/casual-store";

import type { UnifiedTournamentState } from "@/lib/tournament/live-store-types";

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

export function useCasualGamesStore(): {
  games: CasualGameRecord[];
  directory: SchoolPlayerDirectoryEntry[];
  archivedTournaments: ArchivedTournamentItem[];
  adjustments: PlayerAdjustmentItem[];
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
  const [playerWarnings, setPlayerWarnings] = useState<PlayerWarningItem[]>([]);
  const [hydrated, setHydrated] = useState<boolean>(false);

  useEffect(() => {
    setGames(readCasualGames());
    setDirectory(readPlayerDirectory());
    setHydrated(true);

    function syncFromServer() {
      void fetch("/api/casual/sync", { method: "GET", cache: "no-store" })
        .then(async (res) => {
          if (!res.ok) {
            return;
          }
          const payload = (await res.json().catch(() => null)) as {
            directory?: SchoolPlayerDirectoryEntry[];
            games?: CasualGameRecord[];
            archivedTournaments?: ArchivedTournamentItem[];
            adjustments?: PlayerAdjustmentItem[];
            playerWarnings?: PlayerWarningItem[];
            resetAt?: string;
          } | null;
          if (payload === null) {
            return;
          }

          const LAST_RESET_KEY = "coincheirb-season-reset-at";
          const localResetAt =
            window.localStorage.getItem(LAST_RESET_KEY) ?? "";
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
            const cleanDir = payload.directory ?? [];
            const cleanGames = payload.games ?? [];
            window.localStorage.setItem(
              PLAYER_DIRECTORY_STORE_KEY,
              JSON.stringify(cleanDir),
            );
            window.localStorage.setItem(
              CASUAL_STORE_KEY,
              JSON.stringify(cleanGames),
            );
            setDirectory(cleanDir);
            setGames(cleanGames);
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
              setDirectory(merged);
            }
            if (Array.isArray(payload.games)) {
              const localGames = readCasualGames();
              const remoteGameIds = new Set(payload.games.map((g) => g.id));
              const mapG = new Map<string, CasualGameRecord>();
              for (const g of localGames) {
                mapG.set(g.id, g);
                if (!remoteGameIds.has(g.id)) {
                  void fetch("/api/casual/sync", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ action: "upsert_game", game: g }),
                  }).catch(() => {});
                }
              }
              for (const rg of payload.games) {
                const existingLocal = mapG.get(rg.id);
                if (existingLocal === undefined) {
                  mapG.set(rg.id, rg);
                } else {
                  // Conserve toujours la version editee par l'admin, ou celle qui a le plus de donnes / est deja terminee,
                  // pour qu'un GET en vol n'ecrase jamais une donne qui vient d'etre validee localement.
                  const localDealsCount = existingLocal.deals.length;
                  const remoteDealsCount = rg.deals.length;
                  const localDone = existingLocal.status === "completed";
                  const remoteDone = rg.status === "completed";
                  const remoteDisputed = rg.disputeStatus === "open";
                  const remoteResolvedDispute =
                    rg.disputeStatus === "resolved" &&
                    existingLocal.disputeStatus === "open";
                  const localAdminEdit = existingLocal.adminEditedAt ?? "";
                  const remoteAdminEdit = rg.adminEditedAt ?? "";
                  const remoteNewerAdminEdit =
                    remoteAdminEdit.length > 0 &&
                    remoteAdminEdit >= localAdminEdit;
                  const localNewerAdminEdit =
                    localAdminEdit.length > 0 &&
                    localAdminEdit > remoteAdminEdit;

                  if (localNewerAdminEdit) {
                    mapG.set(rg.id, existingLocal);
                  } else if (
                    remoteNewerAdminEdit ||
                    remoteResolvedDispute ||
                    remoteDisputed ||
                    remoteDealsCount > localDealsCount ||
                    (remoteDone && !localDone)
                  ) {
                    mapG.set(rg.id, rg);
                  } else if (
                    localDealsCount > remoteDealsCount ||
                    (localDone && !remoteDone)
                  ) {
                    mapG.set(rg.id, existingLocal);
                    void fetch("/api/casual/sync", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        action: "upsert_game",
                        game: existingLocal,
                      }),
                    }).catch(() => {});
                  } else {
                    mapG.set(rg.id, rg);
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
              setGames(mergedG);
            }
          }
          if (Array.isArray(payload.archivedTournaments)) {
            setArchivedTournaments(payload.archivedTournaments);
          }
          if (Array.isArray(payload.adjustments)) {
            setAdjustments(payload.adjustments);
          }
          if (Array.isArray(payload.playerWarnings)) {
            setPlayerWarnings(payload.playerWarnings);
          }
        })
        .catch(() => {});
    }

    syncFromServer();

    const refreshLocalOnly = () => {
      setGames(readCasualGames());
      setDirectory(readPlayerDirectory());
    };

    const onStorage = (e: StorageEvent) => {
      if (
        e.key === null ||
        e.key === CASUAL_STORE_KEY ||
        e.key === PLAYER_DIRECTORY_STORE_KEY
      ) {
        refreshLocalOnly();
      }
    };

    window.addEventListener(CASUAL_LOCAL_EVENT, refreshLocalOnly);
    window.addEventListener("storage", onStorage);

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        syncFromServer();
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);

    // 60s -> limite les requetes Vercel tout en gardant un filet de secu
    const pollInterval = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        syncFromServer();
      }
    }, 60000);

    let channel: BroadcastChannel | null = null;
    if ("BroadcastChannel" in window) {
      try {
        channel = new BroadcastChannel(CASUAL_BROADCAST_CHANNEL);
        channel.onmessage = () => {
          refreshLocalOnly();
        };
      } catch {
        channel = null;
      }
    }

    return () => {
      window.clearInterval(pollInterval);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener(CASUAL_LOCAL_EVENT, refreshLocalOnly);
      window.removeEventListener("storage", onStorage);
      if (channel !== null) {
        channel.close();
      }
    };
  }, []);

  return {
    games,
    directory,
    archivedTournaments,
    adjustments,
    playerWarnings,
    hydrated,
  };
}
