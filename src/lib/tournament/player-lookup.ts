import {
  normalizeComparisonKey,
  sanitizePlainName,
} from "@/lib/security/sanitize";
import {
  findUnifiedTeam,
  formatOptionalTeamNickname,
  formatPlayersPrimaryName,
  type UnifiedMatchRecord,
  type UnifiedTeamRecord,
  type UnifiedTournamentState,
} from "@/lib/tournament/live-store-types";
import type {
  CasualGameRecord,
  SchoolPlayerDirectoryEntry,
} from "@/lib/casual/casual-store";

export const MY_TEAM_STORAGE_KEY = "coincheirb-my-team-id";

export interface TeamSearchCandidate {
  team: UnifiedTeamRecord;
  playersPrimary: string;
  nickname: string | null;
  matchedPlayerName: string | null;
  partnerName: string | null;
  score: number;
}

export interface TeamMatchTimeline {
  currentMatch: UnifiedMatchRecord | null;
  nextMatch: UnifiedMatchRecord | null;
  opponent: UnifiedTeamRecord | null;
  nextOpponent: UnifiedTeamRecord | null;
  allTeamMatches: UnifiedMatchRecord[];
  isEliminatedInKnockout: boolean;
  isTournamentWinner: boolean;
}

function getFirstToken(name: string): string {
  const norm = normalizeComparisonKey(name);
  const parts = norm.split(" ");
  return parts[0] ?? "";
}

/**
 * Recherche ultra-souple d'un binome par prenom de joueur (prioritaire),
 * surnom d'equipe ou code court (insensible a la casse et aux accents).
 */
export function searchTeamsByFirstName(
  teams: readonly UnifiedTeamRecord[],
  rawQuery: string,
): TeamSearchCandidate[] {
  const q = normalizeComparisonKey(rawQuery);
  if (q.length === 0) {
    return [];
  }

  const results: TeamSearchCandidate[] = [];

  for (const team of teams) {
    const p1Norm = normalizeComparisonKey(team.player1Name);
    const p2Norm = normalizeComparisonKey(team.player2Name);
    const p1First = getFirstToken(team.player1Name);
    const p2First = getFirstToken(team.player2Name);
    const p1LinkedNorm = normalizeComparisonKey(
      team.player1LinkedAccount ?? "",
    );
    const p2LinkedNorm = normalizeComparisonKey(
      team.player2LinkedAccount ?? "",
    );
    const teamNorm = team.normalizedName;
    const codeNorm = normalizeComparisonKey(team.shortCode);

    let score = 0;
    let matchedPlayerName: string | null = null;
    let partnerName: string | null = null;

    if (
      p1First === q ||
      p1Norm === q ||
      (p1LinkedNorm.length > 0 && p1LinkedNorm === q)
    ) {
      score = 100;
      matchedPlayerName = team.player1Name;
      partnerName = team.player2Name;
    } else if (
      p2First === q ||
      p2Norm === q ||
      (p2LinkedNorm.length > 0 && p2LinkedNorm === q)
    ) {
      score = 100;
      matchedPlayerName = team.player2Name;
      partnerName = team.player1Name;
    } else if (
      p1First.startsWith(q) ||
      p1Norm.startsWith(q) ||
      (p1LinkedNorm.length > 0 && p1LinkedNorm.startsWith(q))
    ) {
      score = 80;
      matchedPlayerName = team.player1Name;
      partnerName = team.player2Name;
    } else if (
      p2First.startsWith(q) ||
      p2Norm.startsWith(q) ||
      (p2LinkedNorm.length > 0 && p2LinkedNorm.startsWith(q))
    ) {
      score = 80;
      matchedPlayerName = team.player2Name;
      partnerName = team.player1Name;
    } else if (
      p1Norm.includes(q) ||
      (p1LinkedNorm.length > 0 && p1LinkedNorm.includes(q))
    ) {
      score = 60;
      matchedPlayerName = team.player1Name;
      partnerName = team.player2Name;
    } else if (
      p2Norm.includes(q) ||
      (p2LinkedNorm.length > 0 && p2LinkedNorm.includes(q))
    ) {
      score = 60;
      matchedPlayerName = team.player2Name;
      partnerName = team.player1Name;
    } else if (codeNorm === q) {
      score = 70;
    } else if (teamNorm === q) {
      score = 55;
    } else if (teamNorm.includes(q)) {
      score = 40;
    }

    if (score > 0) {
      results.push({
        team,
        playersPrimary: formatPlayersPrimaryName(
          team.player1Name,
          team.player2Name,
        ),
        nickname: formatOptionalTeamNickname(
          team.teamName,
          team.player1Name,
          team.player2Name,
        ),
        matchedPlayerName,
        partnerName,
        score,
      });
    }
  }

  results.sort((a, b) => {
    if (b.score !== a.score) {
      return b.score - a.score;
    }
    return a.playersPrimary.localeCompare(b.playersPrimary, "fr");
  });

  return results;
}

function getPhaseOrderWeight(phase: UnifiedMatchRecord["phase"]): number {
  if (phase === "pool") {
    return 1;
  }
  if (phase === "round_of_16") {
    return 2;
  }
  if (phase === "quarterfinals") {
    return 3;
  }
  if (phase === "semifinals") {
    return 4;
  }
  return 5;
}

function getOpponentFromMatch(
  match: UnifiedMatchRecord | null,
  teamId: string,
  teams: readonly UnifiedTeamRecord[],
): UnifiedTeamRecord | null {
  if (match === null) {
    return null;
  }
  let oppId: string | null = match.teamBId;
  if (match.teamBId === teamId) {
    oppId = match.teamAId;
  }
  return findUnifiedTeam(teams, oppId);
}

/**
 * Determine automatiquement le match actif et le prochain match d'une equipe
 * en suivant strictement l'ordre du tournoi (Poules Tour 1 -> 2 -> 3 -> 8es -> Quarts -> Demies -> Finale).
 */
export function resolveTeamMatchTimeline(
  teamId: string,
  matches: readonly UnifiedMatchRecord[],
  teams: readonly UnifiedTeamRecord[],
): TeamMatchTimeline {
  const teamMatches = matches
    .filter(
      (m) =>
        m.status !== "bye" && (m.teamAId === teamId || m.teamBId === teamId),
    )
    .sort((a, b) => {
      const phaseDiff =
        getPhaseOrderWeight(a.phase) - getPhaseOrderWeight(b.phase);
      if (phaseDiff !== 0) {
        return phaseDiff;
      }
      return a.roundNumber - b.roundNumber;
    });

  const playableUpcoming = teamMatches.filter(
    (m) =>
      (m.status === "in_progress" || m.status === "pending") &&
      m.teamAId !== null &&
      m.teamBId !== null,
  );

  // Priorise d'abord les matchs en cours (ex. 8e/Quart/Demi ou Tour de poule en cours), puis le prochain a venir
  const inProgressList = playableUpcoming.filter(
    (m) => m.status === "in_progress",
  );
  const pendingList = playableUpcoming.filter((m) => m.status === "pending");

  let currentMatch: UnifiedMatchRecord | null = null;
  let nextMatch: UnifiedMatchRecord | null = null;

  if (inProgressList.length > 0) {
    currentMatch = inProgressList[0] ?? null;
    if (inProgressList.length > 1) {
      nextMatch = inProgressList[1] ?? null;
    } else if (pendingList.length > 0) {
      nextMatch = pendingList[0] ?? null;
    }
  } else if (pendingList.length > 0) {
    currentMatch = pendingList[0] ?? null;
    if (pendingList.length > 1) {
      nextMatch = pendingList[1] ?? null;
    }
  } else if (teamMatches.length > 0) {
    currentMatch = teamMatches[teamMatches.length - 1] ?? null;
  }

  let isEliminatedInKnockout = false;
  let isTournamentWinner = false;

  for (const m of teamMatches) {
    if (
      m.phase !== "pool" &&
      (m.status === "completed" || m.status === "forfeit") &&
      m.winnerTeamId !== null
    ) {
      if (m.phase === "final" && m.winnerTeamId === teamId) {
        isTournamentWinner = true;
      } else if (m.winnerTeamId !== teamId) {
        isEliminatedInKnockout = true;
      }
    }
  }

  return {
    currentMatch,
    nextMatch,
    opponent: getOpponentFromMatch(currentMatch, teamId, teams),
    nextOpponent: getOpponentFromMatch(nextMatch, teamId, teams),
    allTeamMatches: teamMatches,
    isEliminatedInKnockout,
    isTournamentWinner,
  };
}

export function saveMyTeamIdToStorage(teamId: string): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.setItem(MY_TEAM_STORAGE_KEY, teamId);
  } catch {
    // Ignore
  }
}

export function readMyTeamIdFromStorage(): string | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    return window.localStorage.getItem(MY_TEAM_STORAGE_KEY);
  } catch {
    return null;
  }
}

export interface ExistingPlayerAssociationOption {
  optionId: string;
  rawName: string;
  firstName: string;
  partnerName: string | null;
  partnerNamesAll: string[];
  teamId: string | null;
  teamSlot: "player_1" | "player_2" | null;
  teamLabel: string | null;
  sourceLabel: string;
  isDuplicateFirstName: boolean;
  duplicateIndex: number | null;
  suggestedPseudo: string;
  guestNameToClaim: string;
  alreadyLinkedAccount: string | null;
}

/**
 * Construit la liste dedoublonnee des noms de joueurs deja presents
 * (tournoi actif, tournois archives, parties au BAR, annuaire) afin qu'un joueur
 * puisse associer son compte a SON nom existant sans creer de doublon.
 *
 * En cas d'homonymes (ex. Mathis avec Timeo vs Mathis avec Showshow,
 * ou Maxence avec Thomas vs Maxence avec Ghezzouz), chaque occurrence
 * indique clairement avec qui elle joue (`partnerName`, `duplicateIndex`).
 */
export function buildExistingPlayerAssociationOptions(params: {
  tournamentState: UnifiedTournamentState;
  archivedSnapshots?: readonly UnifiedTournamentState[];
  casualGames: readonly CasualGameRecord[];
  directory: readonly SchoolPlayerDirectoryEntry[];
  verifiedPseudos: readonly string[];
  currentAccountPseudo?: string | null;
}): ExistingPlayerAssociationOption[] {
  const verifiedSet = new Set<string>();
  const currentNorm = normalizeComparisonKey(params.currentAccountPseudo ?? "");
  for (const vp of params.verifiedPseudos) {
    const k = normalizeComparisonKey(vp);
    if (k.length > 0 && k !== currentNorm) {
      verifiedSet.add(k);
    }
  }

  interface RawCandidate {
    optionId: string;
    rawName: string;
    firstNameKey: string;
    partnerName: string | null;
    partnerNames: Set<string>;
    teamId: string | null;
    teamSlot: "player_1" | "player_2" | null;
    teamLabel: string | null;
    sourceLabel: string;
    alreadyLinkedAccount: string | null;
  }

  const candidates: RawCandidate[] = [];
  const seenTeamSlotKeys = new Set<string>();

  const registerTournamentTeamSlot = (
    team: UnifiedTeamRecord,
    slot: "player_1" | "player_2",
    isActiveTournament: boolean,
  ) => {
    let rawPlayer = sanitizePlainName(team.player1Name);
    let rawPartner = sanitizePlainName(team.player2Name);
    let linked = team.player1LinkedAccount;
    if (slot === "player_2") {
      rawPlayer = sanitizePlainName(team.player2Name);
      rawPartner = sanitizePlainName(team.player1Name);
      linked = team.player2LinkedAccount;
    }

    const nameKey = normalizeComparisonKey(rawPlayer);
    const partnerKey = normalizeComparisonKey(rawPartner);
    if (nameKey.length < 2) {
      return;
    }

    const dedupKey = `${nameKey}::${partnerKey}`;
    if (seenTeamSlotKeys.has(dedupKey)) {
      return;
    }
    seenTeamSlotKeys.add(dedupKey);

    let teamIdValue: string | null = null;
    let slotValue: "player_1" | "player_2" | null = null;
    let sourceLabel = "Tournoi archivé";
    if (isActiveTournament) {
      teamIdValue = team.id;
      slotValue = slot;
      sourceLabel = "Tournoi";
    }

    const partnerSet = new Set<string>();
    if (rawPartner.length > 0) {
      partnerSet.add(rawPartner);
    }

    let partnerNameVal: string | null = null;
    if (rawPartner.length > 0) {
      partnerNameVal = rawPartner;
    }

    candidates.push({
      optionId: `team-${team.id}-${slot}-${dedupKey}`,
      rawName: rawPlayer,
      firstNameKey: nameKey,
      partnerName: partnerNameVal,
      partnerNames: partnerSet,
      teamId: teamIdValue,
      teamSlot: slotValue,
      teamLabel: formatPlayersPrimaryName(team.player1Name, team.player2Name),
      sourceLabel,
      alreadyLinkedAccount: linked,
    });
  };

  for (const team of params.tournamentState.teams) {
    registerTournamentTeamSlot(team, "player_1", true);
    registerTournamentTeamSlot(team, "player_2", true);
  }

  if (params.archivedSnapshots !== undefined) {
    for (const snap of params.archivedSnapshots) {
      if (snap && Array.isArray(snap.teams)) {
        for (const team of snap.teams) {
          registerTournamentTeamSlot(team, "player_1", false);
          registerTournamentTeamSlot(team, "player_2", false);
        }
      }
    }
  }

  // Enrichit les partenaires depuis les parties libres au BAR + ajoute les joueurs BAR qui ne sont pas dans le tournoi
  const barPartnersByNameKey = new Map<
    string,
    { displayName: string; partners: Map<string, { name: string; count: number }> }
  >();

  const recordBarPair = (p1Raw: string, p2Raw: string) => {
    const p1 = sanitizePlainName(p1Raw);
    const p2 = sanitizePlainName(p2Raw);
    const k1 = normalizeComparisonKey(p1);
    const k2 = normalizeComparisonKey(p2);
    if (k1.length >= 2) {
      let entry = barPartnersByNameKey.get(k1);
      if (entry === undefined) {
        entry = { displayName: p1, partners: new Map() };
        barPartnersByNameKey.set(k1, entry);
      }
      if (k2.length >= 2) {
        const prev = entry.partners.get(k2);
        if (prev !== undefined) {
          prev.count += 1;
        } else {
          entry.partners.set(k2, { name: p2, count: 1 });
        }
      }
    }
  };

  for (const g of params.casualGames) {
    recordBarPair(g.teamA[0], g.teamA[1]);
    recordBarPair(g.teamA[1], g.teamA[0]);
    recordBarPair(g.teamB[0], g.teamB[1]);
    recordBarPair(g.teamB[1], g.teamB[0]);
  }

  const existingNameKeys = new Set<string>(
    candidates.map((c) => c.firstNameKey),
  );

  for (const [nameKey, barInfo] of barPartnersByNameKey.entries()) {
    if (existingNameKeys.has(nameKey)) {
      continue;
    }
    existingNameKeys.add(nameKey);
    const sortedPartners = Array.from(barInfo.partners.values()).sort(
      (a, b) => b.count - a.count,
    );
    const topPartner = sortedPartners[0]?.name ?? null;
    const pSet = new Set<string>();
    for (const sp of sortedPartners.slice(0, 3)) {
      pSet.add(sp.name);
    }
    candidates.push({
      optionId: `bar-${nameKey}`,
      rawName: barInfo.displayName,
      firstNameKey: nameKey,
      partnerName: topPartner,
      partnerNames: pSet,
      teamId: null,
      teamSlot: null,
      teamLabel: null,
      sourceLabel: "Parties au BAR",
      alreadyLinkedAccount: null,
    });
  }

  for (const dirEntry of params.directory) {
    const clean = sanitizePlainName(dirEntry.name);
    const k = normalizeComparisonKey(clean);
    if (k.length < 2 || existingNameKeys.has(k)) {
      continue;
    }
    existingNameKeys.add(k);
    candidates.push({
      optionId: `dir-${k}`,
      rawName: clean,
      firstNameKey: k,
      partnerName: null,
      partnerNames: new Set(),
      teamId: null,
      teamSlot: null,
      teamLabel: null,
      sourceLabel: "Annuaire ENSEIRB",
      alreadyLinkedAccount: null,
    });
  }

  // Comptage des homonymes (meme prenom apparaissant dans plusieurs binomes distincts)
  const countByFirstNameKey = new Map<string, number>();
  for (const cand of candidates) {
    countByFirstNameKey.set(
      cand.firstNameKey,
      (countByFirstNameKey.get(cand.firstNameKey) ?? 0) + 1,
    );
  }

  const seenDuplicateOrder = new Map<string, number>();
  const out: ExistingPlayerAssociationOption[] = [];

  for (const cand of candidates) {
    const count = countByFirstNameKey.get(cand.firstNameKey) ?? 1;
    const isDup = count > 1;
    let dupIndex: number | null = null;
    let suggestedPseudo = cand.rawName;
    if (isDup) {
      const nextIdx = (seenDuplicateOrder.get(cand.firstNameKey) ?? 0) + 1;
      seenDuplicateOrder.set(cand.firstNameKey, nextIdx);
      dupIndex = nextIdx;
      if (cand.partnerName !== null && cand.partnerName.length > 0) {
        suggestedPseudo = `${cand.rawName} (${cand.partnerName})`;
      } else {
        suggestedPseudo = `${cand.rawName} ${nextIdx}`;
      }
    }

    const suggestedKey = normalizeComparisonKey(suggestedPseudo);
    let linkedAccount = cand.alreadyLinkedAccount;
    if (
      linkedAccount === null &&
      !isDup &&
      verifiedSet.has(cand.firstNameKey)
    ) {
      linkedAccount = cand.rawName;
    } else if (linkedAccount === null && verifiedSet.has(suggestedKey)) {
      linkedAccount = suggestedPseudo;
    }

    out.push({
      optionId: cand.optionId,
      rawName: cand.rawName,
      firstName: cand.rawName,
      partnerName: cand.partnerName,
      partnerNamesAll: Array.from(cand.partnerNames),
      teamId: cand.teamId,
      teamSlot: cand.teamSlot,
      teamLabel: cand.teamLabel,
      sourceLabel: cand.sourceLabel,
      isDuplicateFirstName: isDup,
      duplicateIndex: dupIndex,
      suggestedPseudo,
      guestNameToClaim: suggestedPseudo,
      alreadyLinkedAccount: linkedAccount,
    });
  }

  out.sort((a, b) => {
    const nameCmp = a.rawName.localeCompare(b.rawName, "fr");
    if (nameCmp !== 0) {
      return nameCmp;
    }
    const pA = a.partnerName ?? "";
    const pB = b.partnerName ?? "";
    return pA.localeCompare(pB, "fr");
  });

  return out;
}

export function clearMyTeamIdFromStorage(): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.removeItem(MY_TEAM_STORAGE_KEY);
  } catch {
    // Ignore
  }
}
