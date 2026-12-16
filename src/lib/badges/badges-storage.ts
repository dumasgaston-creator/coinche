"use client";

import { useCallback, useEffect, useState } from "react";
import {
  MAX_EQUIPPED_BADGES,
  findBadgeById,
} from "@/lib/badges/badges-catalog";
import { isCreatorPseudo } from "@/lib/badges/badges-engine";
import { normalizeComparisonKey } from "@/lib/security/sanitize";

const EQUIPPED_BADGES_STORAGE_KEY = "coincheirb-equipped-badges-v1";
const EQUIPPED_BADGES_EVENT = "coincheirb-badges-changed";

type EquippedBadgesMap = Record<string, string[]>;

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
  const valid: string[] = [];
  for (const id of stored) {
    if (typeof id === "string" && findBadgeById(id) !== null && !valid.includes(id)) {
      valid.push(id);
    }
    if (valid.length >= MAX_EQUIPPED_BADGES) {
      break;
    }
  }
  return valid;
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
  const clean: string[] = [];
  for (const id of ids) {
    if (findBadgeById(id) !== null && !clean.includes(id)) {
      clean.push(id);
    }
    if (clean.length >= MAX_EQUIPPED_BADGES) {
      break;
    }
  }
  const map = readAllEquippedMap();
  map[key] = clean;
  writeAllEquippedMap(map);
  return clean;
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
    },
    [equippedIds, pseudo, unlockedIds],
  );

  return { equippedIds, toggleEquipBadge };
}
