"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CREATOR_PLAYER_KEYS,
  MAX_EQUIPPED_BADGES,
  findBadgeById,
} from "@/lib/badges/badges-catalog";
import { isCreatorPseudo } from "@/lib/badges/badges-engine";
import { isNetworkSyncDisabled } from "@/lib/offline/offline-mode";
import { normalizeComparisonKey } from "@/lib/security/sanitize";

const EQUIPPED_BADGES_STORAGE_KEY = "coincheirb-equipped-badges-v1";
const EQUIPPED_BADGES_EVENT = "coincheirb-badges-changed";

export type EquippedBadgesMap = Record<string, string[]>;

function readAllEquippedMap(): EquippedBadgesMap {
  if (typeof window === "undefined") {
    return {};
  }
  try {
    const raw = window.localStorage.getItem(EQUIPPED_BADGES_STORAGE_KEY);
    if (raw === null || raw.length === 0) {
      return {};
    }
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed !== "object" || parsed === null) {
      return {};
    }
    return parsed as EquippedBadgesMap;
  } catch {
    return {};
  }
}

function writeAllEquippedMap(map: EquippedBadgesMap): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.setItem(EQUIPPED_BADGES_STORAGE_KEY, JSON.stringify(map));
    window.dispatchEvent(new Event(EQUIPPED_BADGES_EVENT));
  } catch {
    // quota plein ou mode prive
  }
}

function sanitizeBadgeList(ids: readonly unknown[]): string[] {
  const valid: string[] = [];
  for (const id of ids) {
    if (
      typeof id === "string" &&
      findBadgeById(id) !== null &&
      !valid.includes(id)
    ) {
      valid.push(id);
    }
    if (valid.length >= MAX_EQUIPPED_BADGES) {
      break;
    }
  }
  return valid;
}

function defaultEquippedForPseudo(pseudo: string | null | undefined): string[] {
  if (isCreatorPseudo(pseudo)) {
    return ["creator"];
  }
  return [];
}

export function readEquippedBadgeIds(pseudo: string | null | undefined): string[] {
  if (pseudo === null || pseudo === undefined) {
    return [];
  }
  const key = normalizeComparisonKey(pseudo);
  if (key.length === 0) {
    return [];
  }
  const map = readAllEquippedMap();
  const stored = map[key];
  if (!Array.isArray(stored)) {
    return defaultEquippedForPseudo(pseudo);
  }
  return sanitizeBadgeList(stored);
}

export function writeEquippedBadgeIds(
  pseudo: string | null | undefined,
  ids: readonly string[],
): string[] {
  if (pseudo === null || pseudo === undefined) {
    return [];
  }
  const key = normalizeComparisonKey(pseudo);
  if (key.length === 0) {
    return [];
  }
  const clean = sanitizeBadgeList(ids);
  const map = readAllEquippedMap();
  map[key] = clean;
  writeAllEquippedMap(map);
  return clean;
}

// Synchronise les badges equipes avec le serveur pour que les autres joueurs les voient
async function pushEquippedBadgesToServer(ids: readonly string[]): Promise<void> {
  if (typeof window === "undefined" || isNetworkSyncDisabled()) {
    return;
  }
  try {
    const res = await fetch("/api/badges/equipped", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ badgeIds: ids }),
    });
    if (!res.ok) {
      return;
    }
    const json = (await res.json()) as { byKey?: EquippedBadgesMap };
    if (json.byKey !== undefined && typeof json.byKey === "object") {
      const merged: EquippedBadgesMap = {
        ...readAllEquippedMap(),
        ...json.byKey,
      };
      writeAllEquippedMap(merged);
    }
  } catch {
    // Repli local silencieux
  }
}

function isCreatorCandidate(raw: string | null | undefined): boolean {
  if (raw === null || raw === undefined) {
    return false;
  }
  const key = normalizeComparisonKey(raw);
  if (key.length === 0) {
    return false;
  }
  return CREATOR_PLAYER_KEYS.includes(key);
}

// Resout les badges equipes d'un joueur a partir de ses identifiants propres (jamais addedByPseudo)
export function resolveEquippedBadgesForPlayer(
  map: EquippedBadgesMap,
  candidates: readonly (string | null | undefined)[],
): string[] {
  let candidateIsCreator = false;
  for (const raw of candidates) {
    if (isCreatorCandidate(raw)) {
      candidateIsCreator = true;
      break;
    }
  }

  for (const raw of candidates) {
    if (raw === null || raw === undefined) {
      continue;
    }
    const key = normalizeComparisonKey(raw);
    if (key.length === 0) {
      continue;
    }
    const found = map[key];
    if (Array.isArray(found)) {
      const sanitized = sanitizeBadgeList(found);
      if (candidateIsCreator) {
        return sanitized;
      }
      // Bloque le badge Creator pour tt joueur autre que Gaston
      return sanitized.filter((id) => id !== "creator");
    }
  }

  if (candidateIsCreator) {
    return ["creator"];
  }
  return [];
}

// Charge une seule fois la carte partagee des badges equipes pour tout le classement et les profils
export function useAllEquippedBadgesMap(): EquippedBadgesMap {
  const [badgesMap, setBadgesMap] = useState<EquippedBadgesMap>({});

  useEffect(() => {
    setBadgesMap(readAllEquippedMap());

    let cancelled = false;
    const pullServer = async () => {
      if (isNetworkSyncDisabled()) {
        return;
      }
      try {
        const res = await fetch("/api/badges/equipped", { method: "GET" });
        if (!res.ok || cancelled) {
          return;
        }
        const json = (await res.json()) as { byKey?: EquippedBadgesMap };
        if (json.byKey !== undefined && typeof json.byKey === "object" && !cancelled) {
          const merged: EquippedBadgesMap = {
            ...readAllEquippedMap(),
            ...json.byKey,
          };
          setBadgesMap(merged);
        }
      } catch {
        // Ignore hors ligne
      }
    };

    void pullServer();

    const onLocalChange = () => {
      setBadgesMap((prev) => ({
        ...prev,
        ...readAllEquippedMap(),
      }));
    };
    window.addEventListener(EQUIPPED_BADGES_EVENT, onLocalChange);
    window.addEventListener("storage", onLocalChange);

    return () => {
      cancelled = true;
      window.removeEventListener(EQUIPPED_BADGES_EVENT, onLocalChange);
      window.removeEventListener("storage", onLocalChange);
    };
  }, []);

  return badgesMap;
}

export function useEquippedBadges(
  pseudo: string | null | undefined,
  unlockedIds: readonly string[],
): {
  equippedIds: string[];
  toggleEquipBadge: (badgeId: string) => void;
} {
  const [equippedIds, setEquippedIds] = useState<string[]>([]);

  const syncFromStorage = useCallback(() => {
    const raw = readEquippedBadgeIds(pseudo);
    const filtered: string[] = [];
    for (const id of raw) {
      if (unlockedIds.includes(id)) {
        filtered.push(id);
      }
    }
    // Auto-equipe Creator pr gastongast s'il n'a rien choisi, ou Own Creator des qu'il tombe
    if (filtered.length === 0) {
      if (isCreatorPseudo(pseudo) && unlockedIds.includes("creator")) {
        filtered.push("creator");
      } else if (unlockedIds.includes("own-creator")) {
        filtered.push("own-creator");
      }
    }
    setEquippedIds(filtered);
  }, [pseudo, unlockedIds]);

  useEffect(() => {
    syncFromStorage();
    if (typeof window === "undefined") {
      return;
    }
    const handleSync = () => {
      syncFromStorage();
    };
    window.addEventListener(EQUIPPED_BADGES_EVENT, handleSync);
    window.addEventListener("storage", handleSync);
    return () => {
      window.removeEventListener(EQUIPPED_BADGES_EVENT, handleSync);
      window.removeEventListener("storage", handleSync);
    };
  }, [syncFromStorage]);

  const toggleEquipBadge = useCallback(
    (badgeId: string) => {
      if (!unlockedIds.includes(badgeId)) {
        return;
      }
      const next = [...equippedIds];
      const existingIndex = next.indexOf(badgeId);
      if (existingIndex >= 0) {
        next.splice(existingIndex, 1);
      } else {
        if (next.length >= MAX_EQUIPPED_BADGES) {
          next.shift();
        }
        next.push(badgeId);
      }
      const saved = writeEquippedBadgeIds(pseudo, next);
      setEquippedIds(saved);
      void pushEquippedBadgesToServer(saved);
    },
    [equippedIds, pseudo, unlockedIds],
  );

  return { equippedIds, toggleEquipBadge };
}
