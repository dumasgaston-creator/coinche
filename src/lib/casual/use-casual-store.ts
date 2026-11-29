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

export function useCasualGamesStore(): {
  games: CasualGameRecord[];
  directory: SchoolPlayerDirectoryEntry[];
  archivedTournaments: ArchivedTournamentItem[];
  adjustments: PlayerAdjustmentItem[];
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
          } | null;
          if (payload === null) {
            return;
          }
          if (
            Array.isArray(payload.directory) &&
            payload.directory.length > 0
          ) {
            const localDir = readPlayerDirectory();
            const map = new Map<string, SchoolPlayerDirectoryEntry>();
            for (const item of localDir) {
              map.set(item.normalizedKey, item);
            }
            let added = false;
            for (const remoteItem of payload.directory) {
              if (!map.has(remoteItem.normalizedKey)) {
                map.set(remoteItem.normalizedKey, remoteItem);
                added = true;
              }
            }
            if (added) {
              const merged = Array.from(map.values());
              window.localStorage.setItem(
                PLAYER_DIRECTORY_STORE_KEY,
                JSON.stringify(merged),
              );
              setDirectory(merged);
            }
          }
          if (Array.isArray(payload.games) && payload.games.length > 0) {
            const localGames = readCasualGames();
            const mapG = new Map<string, CasualGameRecord>();
            for (const g of localGames) {
              mapG.set(g.id, g);
            }
            let addedG = false;
            for (const rg of payload.games) {
              if (!mapG.has(rg.id)) {
                mapG.set(rg.id, rg);
                addedG = true;
              }
            }
            if (addedG) {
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
        })
        .catch(() => {});
    }

    syncFromServer();

    const refresh = () => {
      setGames(readCasualGames());
      setDirectory(readPlayerDirectory());
      syncFromServer();
    };

    const onStorage = (e: StorageEvent) => {
      if (
        e.key === null ||
        e.key === CASUAL_STORE_KEY ||
        e.key === PLAYER_DIRECTORY_STORE_KEY
      ) {
        refresh();
      }
    };

    window.addEventListener(CASUAL_LOCAL_EVENT, refresh);
    window.addEventListener("storage", onStorage);

    let channel: BroadcastChannel | null = null;
    if ("BroadcastChannel" in window) {
      try {
        channel = new BroadcastChannel(CASUAL_BROADCAST_CHANNEL);
        channel.onmessage = () => {
          refresh();
        };
      } catch {
        channel = null;
      }
    }

    return () => {
      window.removeEventListener(CASUAL_LOCAL_EVENT, refresh);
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
    hydrated,
  };
}
