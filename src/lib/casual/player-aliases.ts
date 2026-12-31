import {
  normalizeComparisonKey,
  sanitizePlainName,
} from "@/lib/security/sanitize";

// Fusions confirmees Santa Coinche <-> BAR
export const BUILTIN_PLAYER_ALIASES: Readonly<Record<string, string>> = {
  lilian: "Grizlilian",
  bigmamat: "Big_mamat",
  tawa: "Tawa33",
  kiekie: "Kieran",
};

// Resout le nom canonique (max 3 sauts pour eviter toute boucle)
export function resolveCanonicalPlayerName(
  rawName: string,
  extraAliases?: Readonly<Record<string, string>>,
): string {
  let current = sanitizePlainName(rawName);
  if (current.length === 0) {
    return "";
  }

  for (let hop = 0; hop < 3; hop += 1) {
    const key = normalizeComparisonKey(current);
    let target: string | undefined = undefined;
    if (extraAliases !== undefined) {
      const fromExtra = extraAliases[key];
      if (fromExtra !== undefined && fromExtra.trim().length > 0) {
        target = fromExtra;
      }
    }
    if (target === undefined) {
      const fromBuiltin = BUILTIN_PLAYER_ALIASES[key];
      if (fromBuiltin !== undefined && fromBuiltin.trim().length > 0) {
        target = fromBuiltin;
      }
    }
    if (target === undefined) {
      break;
    }
    const cleanTarget = sanitizePlainName(target);
    const targetKey = normalizeComparisonKey(cleanTarget);
    if (cleanTarget.length === 0 || targetKey === key) {
      break;
    }
    current = cleanTarget;
  }

  return current;
}

// Retourne toutes les cles liees (noms d'origine, canoniques et alias pointant vers eux)
export function expandPlayerIdentityKeys(
  names: readonly string[],
  extraAliases?: Readonly<Record<string, string>>,
): string[] {
  const keys = new Set<string>();
  const addKey = (raw: string) => {
    const norm = normalizeComparisonKey(raw);
    if (norm.length > 0) {
      keys.add(norm);
    }
  };

  for (const name of names) {
    addKey(name);
    const canon = resolveCanonicalPlayerName(name, extraAliases);
    addKey(canon);
  }

  // Inverse : inclut aussi les alias qui pointent vers une de nos cles
  const mergedAliases: Record<string, string> = { ...BUILTIN_PLAYER_ALIASES };
  if (extraAliases !== undefined) {
    for (const [aliasKey, targetName] of Object.entries(extraAliases)) {
      if (targetName.trim().length > 0) {
        mergedAliases[normalizeComparisonKey(aliasKey)] = targetName;
      }
    }
  }

  for (const [aliasKey, targetName] of Object.entries(mergedAliases)) {
    const targetCanonKey = normalizeComparisonKey(
      resolveCanonicalPlayerName(targetName, extraAliases),
    );
    const targetNormKey = normalizeComparisonKey(targetName);
    if (keys.has(targetCanonKey) || keys.has(targetNormKey)) {
      addKey(aliasKey);
    }
  }

  return Array.from(keys);
}

export interface FuzzyMergeInputCandidate {
  rawName: string;
  sourceLabel: string;
  partnerName: string | null;
  gamesCount: number;
}

export interface FuzzyMergeCandidate {
  rawName: string;
  canonicalName: string;
  playerKey: string;
  sourceLabel: string;
  partnerName: string | null;
  gamesCount: number;
  score: number;
}

function compactKey(raw: string): string {
  return normalizeComparisonKey(raw).replace(/[^a-z0-9]/g, "");
}

function stripDigits(s: string): string {
  return s.replace(/[0-9]+/g, "");
}

function sharedPrefixLength(a: string, b: string): number {
  let limit = a.length;
  if (b.length < limit) {
    limit = b.length;
  }
  let count = 0;
  for (let i = 0; i < limit; i += 1) {
    if (a[i] === b[i]) {
      count += 1;
    } else {
      break;
    }
  }
  return count;
}

function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) {
    return n;
  }
  if (n === 0) {
    return m;
  }

  const prev: number[] = [];
  for (let j = 0; j <= n; j += 1) {
    prev.push(j);
  }

  for (let i = 1; i <= m; i += 1) {
    const curr: number[] = [i];
    for (let j = 1; j <= n; j += 1) {
      let cost = 1;
      if (a[i - 1] === b[j - 1]) {
        cost = 0;
      }
      const delCost = (prev[j] ?? 0) + 1;
      const insCost = (curr[j - 1] ?? 0) + 1;
      const subCost = (prev[j - 1] ?? 0) + cost;
      let best = delCost;
      if (insCost < best) {
        best = insCost;
      }
      if (subCost < best) {
        best = subCost;
      }
      curr.push(best);
    }
    for (let j = 0; j <= n; j += 1) {
      prev[j] = curr[j] ?? 0;
    }
  }

  return prev[n] ?? 0;
}

function scorePairSimilarity(candCompact: string, targetCompact: string): number {
  if (candCompact.length < 3 || targetCompact.length < 3) {
    return 0;
  }
  if (candCompact === targetCompact) {
    return 100;
  }
  const candNoDigits = stripDigits(candCompact);
  const targetNoDigits = stripDigits(targetCompact);
  if (
    candNoDigits.length >= 3 &&
    targetNoDigits.length >= 3 &&
    candNoDigits === targetNoDigits
  ) {
    return 100;
  }

  let shorterLen = candCompact.length;
  let longerLen = targetCompact.length;
  if (targetCompact.length < shorterLen) {
    shorterLen = targetCompact.length;
    longerLen = candCompact.length;
  }

  if (
    shorterLen >= 4 &&
    (candCompact.includes(targetCompact) || targetCompact.includes(candCompact))
  ) {
    return 85;
  }

  const dist = levenshteinDistance(candCompact, targetCompact);
  if (
    (shorterLen >= 4 && dist <= 1) ||
    (shorterLen >= 6 && dist <= 2)
  ) {
    return 75;
  }

  const prefixLen = sharedPrefixLength(candCompact, targetCompact);
  const similarity = 1 - dist / longerLen;
  if (prefixLen >= 3 && similarity >= 0.45) {
    return 65;
  }

  return 0;
}

// Detecte les profils non verifies proches du compte connecte
export function findFuzzyMergeCandidates(params: {
  accountPseudo: string;
  accountFirstName: string;
  candidates: readonly FuzzyMergeInputCandidate[];
  verifiedKeySet: ReadonlySet<string>;
  dismissedKeys: ReadonlySet<string>;
  extraAliases?: Readonly<Record<string, string>>;
}): FuzzyMergeCandidate[] {
  const accountPseudoKey = normalizeComparisonKey(params.accountPseudo);
  const targets: string[] = [];
  const pCompact = compactKey(params.accountPseudo);
  if (pCompact.length >= 3) {
    targets.push(pCompact);
  }
  const fCompact = compactKey(params.accountFirstName);
  if (fCompact.length >= 3 && fCompact !== pCompact) {
    targets.push(fCompact);
  }
  if (targets.length === 0) {
    return [];
  }

  const bestByKey = new Map<string, FuzzyMergeCandidate>();

  for (const cand of params.candidates) {
    const rawClean = sanitizePlainName(cand.rawName);
    const canon = resolveCanonicalPlayerName(rawClean, params.extraAliases);
    const candKey = normalizeComparisonKey(canon);
    const rawKey = normalizeComparisonKey(rawClean);

    if (
      candKey.length < 2 ||
      candKey === accountPseudoKey ||
      rawKey === accountPseudoKey
    ) {
      continue;
    }
    if (
      params.verifiedKeySet.has(candKey) ||
      params.verifiedKeySet.has(rawKey)
    ) {
      continue;
    }
    if (
      params.dismissedKeys.has(candKey) ||
      params.dismissedKeys.has(rawKey)
    ) {
      continue;
    }

    const candCompact = compactKey(rawClean);
    const canonCompact = compactKey(canon);
    let bestScore = 0;
    for (const target of targets) {
      const sRaw = scorePairSimilarity(candCompact, target);
      if (sRaw > bestScore) {
        bestScore = sRaw;
      }
      const sCanon = scorePairSimilarity(canonCompact, target);
      if (sCanon > bestScore) {
        bestScore = sCanon;
      }
    }

    if (bestScore < 65) {
      continue;
    }

    const existing = bestByKey.get(candKey);
    if (
      existing === undefined ||
      bestScore > existing.score ||
      (bestScore === existing.score && cand.gamesCount > existing.gamesCount)
    ) {
      bestByKey.set(candKey, {
        rawName: rawClean,
        canonicalName: canon,
        playerKey: candKey,
        sourceLabel: cand.sourceLabel,
        partnerName: cand.partnerName,
        gamesCount: cand.gamesCount,
        score: bestScore,
      });
    }
  }

  const ranked = Array.from(bestByKey.values()).sort((a, b) => {
    if (b.score !== a.score) {
      return b.score - a.score;
    }
    if (b.gamesCount !== a.gamesCount) {
      return b.gamesCount - a.gamesCount;
    }
    return a.rawName.localeCompare(b.rawName, "fr");
  });

  return ranked.slice(0, 3);
}
