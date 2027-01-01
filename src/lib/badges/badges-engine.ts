// Calcul deterministe des badges debloques a partir des vraies parties & tournois

import {
  BADGES_CATALOG,
  CREATOR_PLAYER_KEYS,
  CREATOR_PSEUDO_KEY,
  OWN_CREATOR_STREAK_TARGET,
  type BadgeDefinition,
} from "@/lib/badges/badges-catalog";
import type { ClubAccountProfile } from "@/lib/auth/use-club-account";
import {
  computeCombinedAnnualLeaderboard,
  computeEnseirbTeamLeaderboard,
  PLACEMENT_MIN_GAMES,
  type CasualGameRecord,
  type PlayerAnnualStandingLive,
} from "@/lib/casual/casual-store";
import {
  extractCasualGameDate,
  extractTournamentDate,
} from "@/lib/casual/period-filter";
import {
  expandPlayerIdentityKeys,
  resolveCanonicalPlayerName,
} from "@/lib/casual/player-aliases";
import type {
  AdminPlayerAdjustmentRecord,
  PlayerPromoLevel,
} from "@/lib/casual/season-persistence";
import { normalizeComparisonKey } from "@/lib/security/sanitize";
import type { UnifiedTournamentState } from "@/lib/tournament/live-store-types";
import { SANTA_COINCHE_ARCHIVED_TOURNAMENT } from "@/lib/tournament/santa-coinche-archive";

export interface CreatorChallengeSummary {
  isCreator: boolean;
  totalMatchesVsCreator: number;
  winsVsCreator: number;
  lossesVsCreator: number;
  currentStreakVsCreator: number;
  bestStreakVsCreator: number;
  unlockedOwnCreator: boolean;
}

export interface EvaluatedBadge {
  definition: BadgeDefinition;
  unlocked: boolean;
  progressCurrent: number;
  progressTarget: number;
  progressLabel: string;
  // Cumul pr les badges mensuels (ex: 2x · Novembre 2026, Decembre 2026)
  earnedCount?: number;
  earnedMonths?: string[];
  // true si l'emplacement Creator est vide (pour un non-createur qui n'a pas encore Own Creator)
  isEmptyCreatorSlot: boolean;
  // true si Own Creator vient remplacer le slot vide de Creator
  replacesCreatorSlot: boolean;
}

const FRENCH_MONTH_NAMES: readonly string[] = [
  "Janvier",
  "Février",
  "Mars",
  "Avril",
  "Mai",
  "Juin",
  "Juillet",
  "Août",
  "Septembre",
  "Octobre",
  "Novembre",
  "Décembre",
];

const FRENCH_MONTH_SHORT: readonly string[] = [
  "Jan.",
  "Fév.",
  "Mars",
  "Avr.",
  "Mai",
  "Juin",
  "Juil.",
  "Août",
  "Sept.",
  "Oct.",
  "Nov.",
  "Déc.",
];

function formatFrenchMonthLabel(ym: string): string {
  const parts = ym.split("-");
  const year = parts[0] ?? "";
  const mNum = Number(parts[1] ?? "1");
  const idx = Math.max(0, Math.min(11, mNum - 1));
  return `${FRENCH_MONTH_NAMES[idx] ?? ""} ${year}`.trim();
}

function formatShortFrenchMonths(yms: readonly string[]): string {
  const shorts = yms.map((ym) => {
    const parts = ym.split("-");
    const mNum = Number(parts[1] ?? "1");
    const idx = Math.max(0, Math.min(11, mNum - 1));
    return FRENCH_MONTH_SHORT[idx] ?? "";
  });
  return shorts.join(", ");
}

export interface PlayerBadgesSnapshot {
  isCreator: boolean;
  creatorChallenge: CreatorChallengeSummary;
  // Slot principal de la ligne Createur (Creator pr gastongast, Own Creator si debloque, sinon slot vide Creator)
  featuredCreatorSlot: EvaluatedBadge;
  badges: EvaluatedBadge[];
  publicUnlockedCount: number;
  secretUnlockedCount: number;
  unlockedCount: number;
  // Uniquement les badges publics pr ne pas spoiler les secrets
  totalCount: number;
}

interface CompletedOpponentMatch {
  timestampMs: number;
  playerWon: boolean;
}

export function isCreatorPseudo(pseudo: string | null | undefined): boolean {
  if (pseudo === null || pseudo === undefined) {
    return false;
  }
  return normalizeComparisonKey(pseudo) === CREATOR_PSEUDO_KEY;
}

function matchesAnyKey(rawName: string, keys: readonly string[]): boolean {
  const norm = normalizeComparisonKey(rawName);
  if (norm.length === 0) {
    return false;
  }
  for (const key of keys) {
    if (key.length > 0 && norm === key) {
      return true;
    }
  }
  return false;
}

function buildPlayerIdentityKeys(
  account: ClubAccountProfile | null,
  explicitPlayerNames?: readonly string[],
  playerAliases?: Readonly<Record<string, string>>,
): string[] {
  const rawNames: string[] = [];
  if (account !== null) {
    if (account.pseudo.length > 0) {
      rawNames.push(account.pseudo);
    }
    if (account.firstName.length > 0) {
      rawNames.push(account.firstName);
    }
  }
  if (explicitPlayerNames !== undefined) {
    for (const name of explicitPlayerNames) {
      if (name.length > 0) {
        rawNames.push(name);
      }
    }
  }
  return expandPlayerIdentityKeys(rawNames, playerAliases);
}

function teamPlayerMatchesKeys(
  rawName: string,
  linkedAccount: string | null | undefined,
  keys: readonly string[],
  playerAliases?: Readonly<Record<string, string>>,
): boolean {
  if (matchesAnyKey(rawName, keys)) {
    return true;
  }
  const canonRaw = resolveCanonicalPlayerName(rawName, playerAliases);
  if (matchesAnyKey(canonRaw, keys)) {
    return true;
  }
  if (linkedAccount !== null && linkedAccount !== undefined && linkedAccount.trim().length > 0) {
    if (matchesAnyKey(linkedAccount, keys)) {
      return true;
    }
    const canonLinked = resolveCanonicalPlayerName(linkedAccount, playerAliases);
    if (matchesAnyKey(canonLinked, keys)) {
      return true;
    }
  }
  return false;
}

function parseTimestampMs(raw: string | null | undefined): number {
  if (raw === null || raw === undefined || raw.length === 0) {
    return 0;
  }
  const ms = Date.parse(raw);
  if (Number.isNaN(ms)) {
    return 0;
  }
  return ms;
}

function formatDayKey(timestampMs: number): string | null {
  if (timestampMs <= 0) {
    return null;
  }
  const dt = new Date(timestampMs);
  if (Number.isNaN(dt.getTime())) {
    return null;
  }
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, "0");
  const d = String(dt.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

// Liste de ts les tournois a analyser (en cours + archives), sans doublon
function collectTournamentSnapshots(
  active: UnifiedTournamentState | null,
  archived?: readonly UnifiedTournamentState[],
): UnifiedTournamentState[] {
  const list: UnifiedTournamentState[] = [];
  const seen = new Set<string>();
  const pushIfNew = (snap: UnifiedTournamentState | null | undefined) => {
    if (snap === null || snap === undefined || snap.matches.length === 0) {
      return;
    }
    const key = `${snap.tournament.title}::${snap.tournament.eventDate}::${snap.matches.length}`;
    if (seen.has(key)) {
      return;
    }
    seen.add(key);
    list.push(snap);
  };
  if (archived !== undefined) {
    for (const arch of archived) {
      pushIfNew(arch);
    }
  }
  pushIfNew(active);
  return list;
}

// Calcule les confrontations directes joueur vs Gaston (en equipes adverses uniquement)
export function evaluateCreatorChallenge(params: {
  account: ClubAccountProfile | null;
  playerKeys?: readonly string[];
  casualGames: readonly CasualGameRecord[];
  tournamentState: UnifiedTournamentState | null;
  archivedSnapshots?: readonly UnifiedTournamentState[];
  playerAliases?: Readonly<Record<string, string>>;
}): CreatorChallengeSummary {
  const preKeys = buildPlayerIdentityKeys(
    params.account,
    params.playerKeys,
    params.playerAliases,
  );
  const isCreator =
    isCreatorPseudo(params.account?.pseudo) ||
    preKeys.includes(CREATOR_PSEUDO_KEY);
  if (isCreator) {
    return {
      isCreator: true,
      totalMatchesVsCreator: 0,
      winsVsCreator: 0,
      lossesVsCreator: 0,
      currentStreakVsCreator: 0,
      bestStreakVsCreator: 0,
      unlockedOwnCreator: false,
    };
  }

  const playerKeys = preKeys;
  if (playerKeys.length === 0) {
    return {
      isCreator: false,
      totalMatchesVsCreator: 0,
      winsVsCreator: 0,
      lossesVsCreator: 0,
      currentStreakVsCreator: 0,
      bestStreakVsCreator: 0,
      unlockedOwnCreator: false,
    };
  }

  const headToHead: CompletedOpponentMatch[] = [];

  // 1. Parties libres terminees (hors localOnly non officielles)
  for (const game of params.casualGames) {
    if (game.status !== "completed" || game.localOnly === true || game.winnerSide === null) {
      continue;
    }
    const playerInA =
      matchesAnyKey(game.teamA[0], playerKeys) || matchesAnyKey(game.teamA[1], playerKeys);
    const playerInB =
      matchesAnyKey(game.teamB[0], playerKeys) || matchesAnyKey(game.teamB[1], playerKeys);
    const creatorInA =
      matchesAnyKey(game.teamA[0], CREATOR_PLAYER_KEYS) ||
      matchesAnyKey(game.teamA[1], CREATOR_PLAYER_KEYS);
    const creatorInB =
      matchesAnyKey(game.teamB[0], CREATOR_PLAYER_KEYS) ||
      matchesAnyKey(game.teamB[1], CREATOR_PLAYER_KEYS);

    // Il faut etre dans l'equipe adverse de Gaston (pas son partenaire)
    if (playerInA && creatorInB && !creatorInA && !playerInB) {
      headToHead.push({
        timestampMs: parseTimestampMs(game.completedAt ?? game.createdAt),
        playerWon: game.winnerSide === "team_a",
      });
    } else if (playerInB && creatorInA && !creatorInB && !playerInA) {
      headToHead.push({
        timestampMs: parseTimestampMs(game.completedAt ?? game.createdAt),
        playerWon: game.winnerSide === "team_b",
      });
    }
  }

  // 2. Matchs de tournois officiels termines (actuel + archives)
  const allTourneySnaps = collectTournamentSnapshots(
    params.tournamentState,
    params.archivedSnapshots,
  );
  for (const tourneySnap of allTourneySnaps) {
    const teamById = new Map(tourneySnap.teams.map((t) => [t.id, t]));
    for (const match of tourneySnap.matches) {
      if (match.status !== "completed" || match.winnerTeamId === null) {
        continue;
      }
      if (match.teamAId === null || match.teamBId === null) {
        continue;
      }
      const teamA = teamById.get(match.teamAId);
      const teamB = teamById.get(match.teamBId);
      if (teamA === undefined || teamB === undefined) {
        continue;
      }
      const playerInA =
        teamPlayerMatchesKeys(
          teamA.player1Name,
          teamA.player1LinkedAccount,
          playerKeys,
          params.playerAliases,
        ) ||
        teamPlayerMatchesKeys(
          teamA.player2Name,
          teamA.player2LinkedAccount,
          playerKeys,
          params.playerAliases,
        );
      const playerInB =
        teamPlayerMatchesKeys(
          teamB.player1Name,
          teamB.player1LinkedAccount,
          playerKeys,
          params.playerAliases,
        ) ||
        teamPlayerMatchesKeys(
          teamB.player2Name,
          teamB.player2LinkedAccount,
          playerKeys,
          params.playerAliases,
        );
      const creatorInA =
        matchesAnyKey(teamA.player1Name, CREATOR_PLAYER_KEYS) ||
        matchesAnyKey(teamA.player2Name, CREATOR_PLAYER_KEYS);
      const creatorInB =
        matchesAnyKey(teamB.player1Name, CREATOR_PLAYER_KEYS) ||
        matchesAnyKey(teamB.player2Name, CREATOR_PLAYER_KEYS);

      const matchTs =
        parseTimestampMs(tourneySnap.updatedAt) +
        match.roundNumber * 60_000;
      if (playerInA && creatorInB && !creatorInA && !playerInB) {
        headToHead.push({
          timestampMs: matchTs,
          playerWon: match.winnerTeamId === teamA.id,
        });
      } else if (playerInB && creatorInA && !creatorInB && !playerInA) {
        headToHead.push({
          timestampMs: matchTs,
          playerWon: match.winnerTeamId === teamB.id,
        });
      }
    }
  }

  // Tri chronologique pr evaluer la vraie serie de 3 victoires en 3 matchs
  headToHead.sort((a, b) => a.timestampMs - b.timestampMs);

  let wins = 0;
  let losses = 0;
  let currentStreak = 0;
  let bestStreak = 0;

  for (const item of headToHead) {
    if (item.playerWon) {
      wins += 1;
      currentStreak += 1;
      if (currentStreak > bestStreak) {
        bestStreak = currentStreak;
      }
    } else {
      losses += 1;
      currentStreak = 0;
    }
  }

  return {
    isCreator: false,
    totalMatchesVsCreator: headToHead.length,
    winsVsCreator: wins,
    lossesVsCreator: losses,
    currentStreakVsCreator: currentStreak,
    bestStreakVsCreator: bestStreak,
    unlockedOwnCreator: bestStreak >= OWN_CREATOR_STREAK_TARGET,
  };
}

// Calcule l'ensemble des badges d'un joueur (createur, couronnes, mois, anciennete, maitrises)
export function evaluatePlayerBadges(params: {
  account: ClubAccountProfile | null;
  playerKeys?: readonly string[];
  casualGames: readonly CasualGameRecord[];
  tournamentState: UnifiedTournamentState | null;
  archivedSnapshots?: readonly UnifiedTournamentState[];
  adjustments?: readonly AdminPlayerAdjustmentRecord[];
  playerAliases?: Readonly<Record<string, string>>;
  playerPromos?: Readonly<Record<string, PlayerPromoLevel>>;
  now?: Date;
}): PlayerBadgesSnapshot {
  const playerKeys = buildPlayerIdentityKeys(
    params.account,
    params.playerKeys,
    params.playerAliases,
  );
  const isCreator =
    isCreatorPseudo(params.account?.pseudo) ||
    playerKeys.includes(CREATOR_PSEUDO_KEY);
  const creatorChallenge = evaluateCreatorChallenge(params);

  // Collecte des stats reelles sur les parties terminees
  let completedMatches = 0;
  let capotCount = 0;
  let generaleCount = 0;
  let coincheCount = 0;
  let nightOwlCount = 0;
  let currentCleanStreak = 0;
  let bestCleanStreak = 0;
  // Compteurs pr les badges secrets
  let fannyCount = 0;
  let remontadaCount = 0;
  let surcoincheWinCount = 0;
  let photoFinishCount = 0;
  let overkillCount = 0;
  const gamesPerDay = new Map<string, number>();
  const winningPartnerKeys = new Set<string>();
  const allMatchOutcomes: CompletedOpponentMatch[] = [];
  const yearsPlayed = new Set<number>();
  const partnerCounts = new Map<string, number>();

  const playerGamesChrono = params.casualGames
    .filter((g) => g.status === "completed" && g.localOnly !== true)
    .sort(
      (a, b) =>
        parseTimestampMs(a.completedAt ?? a.createdAt) -
        parseTimestampMs(b.completedAt ?? b.createdAt),
    );

  for (const game of playerGamesChrono) {
    if (playerKeys.length === 0) {
      break;
    }
    const inA =
      matchesAnyKey(game.teamA[0], playerKeys) || matchesAnyKey(game.teamA[1], playerKeys);
    const inB =
      matchesAnyKey(game.teamB[0], playerKeys) || matchesAnyKey(game.teamB[1], playerKeys);
    if (!inA && !inB) {
      continue;
    }

    completedMatches += 1;
    const gameTs = parseTimestampMs(game.completedAt ?? game.createdAt);
    const dayKey = formatDayKey(gameTs);
    if (dayKey !== null) {
      gamesPerDay.set(dayKey, (gamesPerDay.get(dayKey) ?? 0) + 1);
    }

    let wonCasual = false;
    if (game.winnerSide !== null) {
      wonCasual =
        (inA && game.winnerSide === "team_a") ||
        (inB && game.winnerSide === "team_b");
      allMatchOutcomes.push({ timestampMs: gameTs, playerWon: wonCasual });
    }

    let myScore = game.scoreB;
    let oppScore = game.scoreA;
    if (inA) {
      myScore = game.scoreA;
      oppScore = game.scoreB;
    }
    if (wonCasual) {
      if (oppScore === 0 && myScore > 0) {
        fannyCount += 1;
      }
      if (myScore - oppScore > 0 && myScore - oppScore <= 20) {
        photoFinishCount += 1;
      }
      if (myScore >= 1300) {
        overkillCount += 1;
      }
    }

    const refDate = new Date(gameTs);
    if (!Number.isNaN(refDate.getTime())) {
      yearsPlayed.add(refDate.getFullYear());
      const hour = refDate.getHours();
      if (hour >= 0 && hour < 5) {
        nightOwlCount += 1;
      }
    }

    // Comptage partenaire fidele
    let myPair = game.teamB;
    if (inA) {
      myPair = game.teamA;
    }
    let partnerRaw = myPair[1];
    if (matchesAnyKey(myPair[1], playerKeys)) {
      partnerRaw = myPair[0];
    }
    const partnerKey = normalizeComparisonKey(
      resolveCanonicalPlayerName(partnerRaw, params.playerAliases),
    );
    if (partnerKey.length > 0 && !playerKeys.includes(partnerKey)) {
      const prev = partnerCounts.get(partnerKey) ?? 0;
      partnerCounts.set(partnerKey, prev + 1);
      if (wonCasual) {
        winningPartnerKeys.add(partnerKey);
      }
    }

    // Donnes speciales + detection remontada / surcoinche x4
    let hadParlante = false;
    let runMy = 0;
    let runOpp = 0;
    let hadBigDeficit = false;
    const sortedDeals = [...game.deals].sort((a, b) => a.dealNumber - b.dealNumber);
    for (const deal of sortedDeals) {
      let myDealPts = deal.pointsTeamB;
      let oppDealPts = deal.pointsTeamA;
      if (inA) {
        myDealPts = deal.pointsTeamA;
        oppDealPts = deal.pointsTeamB;
      }
      runMy += myDealPts;
      runOpp += oppDealPts;
      if (runMy - runOpp <= -400) {
        hadBigDeficit = true;
      }

      if (deal.specialTag === "capot") {
        capotCount += 1;
      } else if (deal.specialTag === "generale") {
        generaleCount += 1;
      } else if (deal.specialTag === "coinche" || deal.specialTag === "surcoinche") {
        coincheCount += 1;
        if (deal.specialTag === "surcoinche" && myDealPts >= 320) {
          surcoincheWinCount += 1;
        }
      } else if (deal.specialTag === "parlante") {
        hadParlante = true;
      }
    }
    if (wonCasual && hadBigDeficit) {
      remontadaCount += 1;
    }

    if (hadParlante) {
      currentCleanStreak = 0;
    } else {
      currentCleanStreak += 1;
      if (currentCleanStreak > bestCleanStreak) {
        bestCleanStreak = currentCleanStreak;
      }
    }
  }

  let bestPartnerGames = 0;
  for (const count of partnerCounts.values()) {
    if (count > bestPartnerGames) {
      bestPartnerGames = count;
    }
  }

  // Tournois officiels (en cours + archives) : podium & annee
  let wonTournament = false;
  let reachedFinal = false;
  let reachedSemis = false;
  const allTourneySnaps = collectTournamentSnapshots(
    params.tournamentState,
    params.archivedSnapshots,
  );
  if (playerKeys.length > 0) {
    for (const tourneySnap of allTourneySnaps) {
      const teamById = new Map(tourneySnap.teams.map((t) => [t.id, t]));
      for (const match of tourneySnap.matches) {
        if (match.status !== "completed" && match.status !== "forfeit") {
          continue;
        }
        let teamA = undefined;
        if (match.teamAId !== null) {
          teamA = teamById.get(match.teamAId);
        }
        let teamB = undefined;
        if (match.teamBId !== null) {
          teamB = teamById.get(match.teamBId);
        }
        const inA =
          teamA !== undefined &&
          (teamPlayerMatchesKeys(
            teamA.player1Name,
            teamA.player1LinkedAccount,
            playerKeys,
            params.playerAliases,
          ) ||
            teamPlayerMatchesKeys(
              teamA.player2Name,
              teamA.player2LinkedAccount,
              playerKeys,
              params.playerAliases,
            ));
        const inB =
          teamB !== undefined &&
          (teamPlayerMatchesKeys(
            teamB.player1Name,
            teamB.player1LinkedAccount,
            playerKeys,
            params.playerAliases,
          ) ||
            teamPlayerMatchesKeys(
              teamB.player2Name,
              teamB.player2LinkedAccount,
              playerKeys,
              params.playerAliases,
            ));
        if (!inA && !inB) {
          continue;
        }
        completedMatches += 1;
        const tTs =
          parseTimestampMs(tourneySnap.updatedAt) +
          match.roundNumber * 60_000;
        const tDayKey = formatDayKey(parseTimestampMs(tourneySnap.updatedAt));
        if (tDayKey !== null) {
          gamesPerDay.set(tDayKey, (gamesPerDay.get(tDayKey) ?? 0) + 1);
        }
        let wonTourney = false;
        if (match.winnerTeamId !== null) {
          wonTourney =
            (inA && teamA !== undefined && match.winnerTeamId === teamA.id) ||
            (inB && teamB !== undefined && match.winnerTeamId === teamB.id);
          allMatchOutcomes.push({ timestampMs: tTs, playerWon: wonTourney });
        }
        if (wonTourney && match.status === "completed") {
          let myTScore = match.scoreTeamB;
          let oppTScore = match.scoreTeamA;
          if (inA) {
            myTScore = match.scoreTeamA;
            oppTScore = match.scoreTeamB;
          }
          if (oppTScore === 0 && myTScore > 0) {
            fannyCount += 1;
          }
          if (myTScore - oppTScore > 0 && myTScore - oppTScore <= 20) {
            photoFinishCount += 1;
          }
          if (myTScore >= 1300) {
            overkillCount += 1;
          }
          let myT = teamB;
          if (inA) {
            myT = teamA;
          }
          if (myT !== undefined) {
            let pRaw = myT.player2Name;
            if (
              teamPlayerMatchesKeys(
                myT.player2Name,
                myT.player2LinkedAccount,
                playerKeys,
                params.playerAliases,
              )
            ) {
              pRaw = myT.player1Name;
            }
            const pKey = normalizeComparisonKey(
              resolveCanonicalPlayerName(pRaw, params.playerAliases),
            );
            if (pKey.length > 0 && !playerKeys.includes(pKey)) {
              winningPartnerKeys.add(pKey);
            }
          }
        }
        const dt = new Date(parseTimestampMs(tourneySnap.updatedAt));
        if (!Number.isNaN(dt.getTime())) {
          yearsPlayed.add(dt.getFullYear());
        }
        if (match.phase === "semifinals") {
          reachedSemis = true;
        }
        if (match.phase === "final") {
          reachedSemis = true;
          reachedFinal = true;
          if (
            (inA && teamA !== undefined && match.winnerTeamId === teamA.id) ||
            (inB && teamB !== undefined && match.winnerTeamId === teamB.id)
          ) {
            wonTournament = true;
          }
        }
      }
    }
  }

  // Classement annuel (Top 1..5 / Top 10 individuel + Top 1 equipe + leader actuel)
  let annualRank: number | null = null;
  let annualTeamRank: number | null = null;
  let currentLeaderKey: string | null = null;
  if (params.tournamentState !== null && playerKeys.length > 0) {
    const standings = computeCombinedAnnualLeaderboard(
      params.casualGames,
      params.tournamentState,
      undefined,
      params.archivedSnapshots,
      params.playerAliases,
    );
    for (const row of standings) {
      if (currentLeaderKey === null && row.isPlaced && row.rank === 1) {
        currentLeaderKey = row.playerKey;
      }
      if (
        annualRank === null &&
        (playerKeys.includes(row.playerKey) ||
          matchesAnyKey(row.displayName, playerKeys))
      ) {
        if (row.isPlaced && row.rank > 0) {
          annualRank = row.rank;
        }
      }
    }

    const teamStandings = computeEnseirbTeamLeaderboard(
      params.casualGames,
      params.tournamentState,
      undefined,
      params.archivedSnapshots,
      params.playerAliases,
    );
    for (const tRow of teamStandings) {
      if (!tRow.isPlaced || tRow.rank <= 0) {
        continue;
      }
      const p1Key = normalizeComparisonKey(
        resolveCanonicalPlayerName(tRow.player1Name, params.playerAliases),
      );
      const p2Key = normalizeComparisonKey(
        resolveCanonicalPlayerName(tRow.player2Name, params.playerAliases),
      );
      if (playerKeys.includes(p1Key) || playerKeys.includes(p2Key)) {
        annualTeamRank = tRow.rank;
        break;
      }
    }
  }

  // Verification Chasseur de Geant (a battu le #1 actuel)
  let beatCurrentLeader = false;
  if (
    currentLeaderKey !== null &&
    !playerKeys.includes(currentLeaderKey) &&
    playerKeys.length > 0
  ) {
    const leaderKeys = [currentLeaderKey];
    for (const game of playerGamesChrono) {
      if (game.winnerSide === null) {
        continue;
      }
      const pInA =
        matchesAnyKey(game.teamA[0], playerKeys) ||
        matchesAnyKey(game.teamA[1], playerKeys);
      const pInB =
        matchesAnyKey(game.teamB[0], playerKeys) ||
        matchesAnyKey(game.teamB[1], playerKeys);
      const lInA =
        matchesAnyKey(
          resolveCanonicalPlayerName(game.teamA[0], params.playerAliases),
          leaderKeys,
        ) ||
        matchesAnyKey(
          resolveCanonicalPlayerName(game.teamA[1], params.playerAliases),
          leaderKeys,
        );
      const lInB =
        matchesAnyKey(
          resolveCanonicalPlayerName(game.teamB[0], params.playerAliases),
          leaderKeys,
        ) ||
        matchesAnyKey(
          resolveCanonicalPlayerName(game.teamB[1], params.playerAliases),
          leaderKeys,
        );
      if (
        (pInA && lInB && game.winnerSide === "team_a") ||
        (pInB && lInA && game.winnerSide === "team_b")
      ) {
        beatCurrentLeader = true;
        break;
      }
    }
    if (!beatCurrentLeader) {
      for (const tourneySnap of allTourneySnaps) {
        const teamById = new Map(tourneySnap.teams.map((t) => [t.id, t]));
        for (const match of tourneySnap.matches) {
          if (match.status !== "completed" || match.winnerTeamId === null) {
            continue;
          }
          if (match.teamAId === null || match.teamBId === null) {
            continue;
          }
          const tA = teamById.get(match.teamAId);
          const tB = teamById.get(match.teamBId);
          if (tA === undefined || tB === undefined) {
            continue;
          }
          const pInA =
            teamPlayerMatchesKeys(tA.player1Name, tA.player1LinkedAccount, playerKeys, params.playerAliases) ||
            teamPlayerMatchesKeys(tA.player2Name, tA.player2LinkedAccount, playerKeys, params.playerAliases);
          const pInB =
            teamPlayerMatchesKeys(tB.player1Name, tB.player1LinkedAccount, playerKeys, params.playerAliases) ||
            teamPlayerMatchesKeys(tB.player2Name, tB.player2LinkedAccount, playerKeys, params.playerAliases);
          const lInA =
            teamPlayerMatchesKeys(tA.player1Name, tA.player1LinkedAccount, leaderKeys, params.playerAliases) ||
            teamPlayerMatchesKeys(tA.player2Name, tA.player2LinkedAccount, leaderKeys, params.playerAliases);
          const lInB =
            teamPlayerMatchesKeys(tB.player1Name, tB.player1LinkedAccount, leaderKeys, params.playerAliases) ||
            teamPlayerMatchesKeys(tB.player2Name, tB.player2LinkedAccount, leaderKeys, params.playerAliases);
          if (
            (pInA && lInB && match.winnerTeamId === tA.id) ||
            (pInB && lInA && match.winnerTeamId === tB.id)
          ) {
            beatCurrentLeader = true;
            break;
          }
        }
        if (beatCurrentLeader) {
          break;
        }
      }
    }
  }

  let maxGamesSameDay = 0;
  for (const dayCount of gamesPerDay.values()) {
    if (dayCount > maxGamesSameDay) {
      maxGamesSameDay = dayCount;
    }
  }

  // Promo silencieuse pr l'anciennete interne
  let resolvedPromo: PlayerPromoLevel | null = null;
  if (params.playerPromos !== undefined) {
    for (const pk of playerKeys) {
      const hit = params.playerPromos[pk];
      if (hit === "1A" || hit === "2A" || hit === "3A+") {
        resolvedPromo = hit;
        break;
      }
    }
  }

  // Record de victoires consecutives (Max Winstreak)
  allMatchOutcomes.sort((a, b) => a.timestampMs - b.timestampMs);
  let currentWinStreak = 0;
  let bestWinStreak = 0;
  for (const outcome of allMatchOutcomes) {
    if (outcome.playerWon) {
      currentWinStreak += 1;
      if (currentWinStreak > bestWinStreak) {
        bestWinStreak = currentWinStreak;
      }
    } else {
      currentWinStreak = 0;
    }
  }

  // Classement mensuel simplifie + annees civiles cloturees (ex. 2026 en 2027)
  const now = params.now ?? new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;

  const annualChampionYears: string[] = [];
  const annualTeamTop1Years: string[] = [];
  const annualTop3Years: string[] = [];
  const annualTop5Years: string[] = [];
  const annualTop10Years: string[] = [];

  if (playerKeys.length > 0 && params.tournamentState !== null) {
    const closedYearSet = new Set<number>();
    for (const game of playerGamesChrono) {
      const dt = extractCasualGameDate(game);
      if (dt !== null && dt.getFullYear() < currentYear) {
        closedYearSet.add(dt.getFullYear());
      }
    }
    for (const snap of allTourneySnaps) {
      const dt = extractTournamentDate(snap);
      if (dt !== null && dt.getFullYear() < currentYear) {
        closedYearSet.add(dt.getFullYear());
      }
    }
    if (
      currentYear > 2026 &&
      SANTA_COINCHE_ARCHIVED_TOURNAMENT.snapshotState !== undefined
    ) {
      closedYearSet.add(2026);
    }

    const sortedClosedYears = Array.from(closedYearSet).sort((a, b) => a - b);
    for (const closedYear of sortedClosedYears) {
      const yearGames = params.casualGames.filter((g) => {
        const dt = extractCasualGameDate(g);
        return dt !== null && dt.getFullYear() === closedYear;
      });
      const yearTourneys: UnifiedTournamentState[] = [];
      const seenY = new Set<string>();
      const pushY = (snap: UnifiedTournamentState | null | undefined) => {
        if (snap === null || snap === undefined || snap.matches.length === 0) {
          return;
        }
        const dt = extractTournamentDate(snap);
        if (dt === null || dt.getFullYear() !== closedYear) {
          return;
        }
        const key = `${snap.tournament.title}::${snap.tournament.eventDate}::${snap.matches.length}`;
        if (seenY.has(key)) {
          return;
        }
        seenY.add(key);
        yearTourneys.push(snap);
      };
      for (const snap of allTourneySnaps) {
        pushY(snap);
      }
      if (closedYear === 2026) {
        pushY(SANTA_COINCHE_ARCHIVED_TOURNAMENT.snapshotState);
      }
      if (yearGames.length === 0 && yearTourneys.length === 0) {
        continue;
      }

      const emptyTourney: UnifiedTournamentState = {
        ...params.tournamentState,
        teams: [],
        pools: [],
        matches: [],
      };
      let yearStandings = computeCombinedAnnualLeaderboard(
        yearGames,
        emptyTourney,
        [],
        yearTourneys,
        params.playerAliases,
      );

      // Applique les ajustements admin dates de cette annee cloturee
      const yearAdjs = (params.adjustments ?? []).filter((adj) => {
        const ms = Date.parse(adj.updatedAt);
        if (Number.isNaN(ms)) {
          return false;
        }
        return new Date(ms).getFullYear() === closedYear;
      });
      if (yearAdjs.length > 0) {
        const byKey = new Map<string, PlayerAnnualStandingLive>();
        for (const row of yearStandings) {
          byKey.set(row.playerKey, { ...row });
        }
        for (const adj of yearAdjs) {
          const hit = byKey.get(adj.playerKey);
          if (hit !== undefined) {
            hit.annualPoints = Math.max(100, hit.annualPoints + adj.bonusPoints);
            hit.gamesWon = Math.max(0, hit.gamesWon + adj.bonusWins);
            hit.gamesLost = Math.max(0, hit.gamesLost + adj.bonusLosses);
            hit.gamesPlayed = hit.gamesWon + hit.gamesLost;
            hit.casualGames = Math.max(
              0,
              hit.casualGames + adj.bonusWins + adj.bonusLosses,
            );
            hit.isPlaced = hit.casualGames >= PLACEMENT_MIN_GAMES;
            if (hit.gamesPlayed > 0) {
              hit.winRatePercent = Math.round(
                (hit.gamesWon * 100) / hit.gamesPlayed,
              );
            }
          }
        }
        const resorted = Array.from(byKey.values()).sort((a, b) => {
          if (a.isPlaced !== b.isPlaced) {
            if (a.isPlaced) {
              return -1;
            }
            return 1;
          }
          if (!a.isPlaced && b.casualGames !== a.casualGames) {
            return b.casualGames - a.casualGames;
          }
          if (b.annualPoints !== a.annualPoints) {
            return b.annualPoints - a.annualPoints;
          }
          if (b.gamesWon !== a.gamesWon) {
            return b.gamesWon - a.gamesWon;
          }
          return b.netBalance - a.netBalance;
        });
        let rIdx = 0;
        yearStandings = resorted.map((item) => {
          if (item.isPlaced) {
            rIdx += 1;
            return { ...item, rank: rIdx };
          }
          return { ...item, rank: 0 };
        });
      }

      const placedInYear = yearStandings.filter((r) => r.isPlaced && r.rank > 0);
      let effectiveRankForYear: number | null = null;
      if (placedInYear.length > 0) {
        for (const r of placedInYear) {
          if (
            playerKeys.includes(r.playerKey) ||
            matchesAnyKey(r.displayName, playerKeys)
          ) {
            effectiveRankForYear = r.rank;
            break;
          }
        }
      } else {
        const activeInYear = yearStandings.filter((r) => r.gamesPlayed > 0);
        for (let i = 0; i < activeInYear.length; i += 1) {
          const r = activeInYear[i];
          if (
            r !== undefined &&
            (playerKeys.includes(r.playerKey) ||
              matchesAnyKey(r.displayName, playerKeys))
          ) {
            effectiveRankForYear = i + 1;
            break;
          }
        }
      }

      if (effectiveRankForYear !== null) {
        const yLabel = String(closedYear);
        if (effectiveRankForYear === 1) {
          annualChampionYears.push(yLabel);
        }
        if (effectiveRankForYear <= 3) {
          annualTop3Years.push(yLabel);
        }
        if (effectiveRankForYear <= 5) {
          annualTop5Years.push(yLabel);
        }
        if (effectiveRankForYear <= 10) {
          annualTop10Years.push(yLabel);
        }
      }

      const yearTeamStandings = computeEnseirbTeamLeaderboard(
        yearGames,
        emptyTourney,
        [],
        yearTourneys,
        params.playerAliases,
      );
      const topTeam = yearTeamStandings.find((t) => t.isPlaced && t.rank === 1);
      if (topTeam !== undefined) {
        const p1k = normalizeComparisonKey(
          resolveCanonicalPlayerName(topTeam.player1Name, params.playerAliases),
        );
        const p2k = normalizeComparisonKey(
          resolveCanonicalPlayerName(topTeam.player2Name, params.playerAliases),
        );
        if (playerKeys.includes(p1k) || playerKeys.includes(p2k)) {
          annualTeamTop1Years.push(String(closedYear));
        }
      }
    }
  }

  const monthlyTop1Months: string[] = [];
  const monthlyTop3Months: string[] = [];
  const monthlyTop10Months: string[] = [];
  const monthlyTeamTop1Months: string[] = [];
  if (playerKeys.length > 0) {
    const monthScores = new Map<string, Map<string, number>>();
    const monthTeamScores = new Map<string, Map<string, number>>();
    for (const game of playerGamesChrono) {
      const dt = new Date(parseTimestampMs(game.completedAt ?? game.createdAt));
      if (Number.isNaN(dt.getTime())) {
        continue;
      }
      const gameYear = dt.getFullYear();
      const mIdx = dt.getMonth() + 1;
      if (
        gameYear > currentYear ||
        (gameYear === currentYear && mIdx >= currentMonth)
      ) {
        continue;
      }
      const ymKey = `${gameYear}-${String(mIdx).padStart(2, "0")}`;
      let board = monthScores.get(ymKey);
      if (board === undefined) {
        board = new Map<string, number>();
        monthScores.set(ymKey, board);
      }
      let teamBoard = monthTeamScores.get(ymKey);
      if (teamBoard === undefined) {
        teamBoard = new Map<string, number>();
        monthTeamScores.set(ymKey, teamBoard);
      }
      let winners = game.teamB;
      let losers = game.teamA;
      if (game.winnerSide === "team_a") {
        winners = game.teamA;
        losers = game.teamB;
      }
      const winnerKeys: string[] = [];
      for (const w of winners) {
        const k = normalizeComparisonKey(
          resolveCanonicalPlayerName(w, params.playerAliases),
        );
        if (k.length > 0) {
          board.set(k, (board.get(k) ?? 0) + 3);
          winnerKeys.push(k);
        }
      }
      if (winnerKeys.length === 2) {
        const sortedW = [...winnerKeys].sort();
        const tKey = `${sortedW[0]}::${sortedW[1]}`;
        teamBoard.set(tKey, (teamBoard.get(tKey) ?? 0) + 3);
      }
      const loserKeys: string[] = [];
      for (const l of losers) {
        const k = normalizeComparisonKey(
          resolveCanonicalPlayerName(l, params.playerAliases),
        );
        if (k.length > 0) {
          board.set(k, (board.get(k) ?? 0) + 1);
          loserKeys.push(k);
        }
      }
      if (loserKeys.length === 2) {
        const sortedL = [...loserKeys].sort();
        const tKey = `${sortedL[0]}::${sortedL[1]}`;
        teamBoard.set(tKey, (teamBoard.get(tKey) ?? 0) + 1);
      }
    }
    const sortedMonthKeys = Array.from(monthScores.keys()).sort();
    for (const ymKey of sortedMonthKeys) {
      const board = monthScores.get(ymKey);
      if (board === undefined) {
        continue;
      }
      const sorted = Array.from(board.entries()).sort((a, b) => b[1] - a[1]);
      const top1 = sorted.slice(0, 1);
      for (const [k] of top1) {
        if (playerKeys.includes(k)) {
          monthlyTop1Months.push(ymKey);
          break;
        }
      }
      const top3 = sorted.slice(0, 3);
      for (const [k] of top3) {
        if (playerKeys.includes(k)) {
          monthlyTop3Months.push(ymKey);
          break;
        }
      }
      const top10 = sorted.slice(0, 10);
      for (const [k] of top10) {
        if (playerKeys.includes(k)) {
          monthlyTop10Months.push(ymKey);
          break;
        }
      }
    }
    const sortedTeamMonthKeys = Array.from(monthTeamScores.keys()).sort();
    for (const ymKey of sortedTeamMonthKeys) {
      const teamBoard = monthTeamScores.get(ymKey);
      if (teamBoard === undefined) {
        continue;
      }
      const sortedT = Array.from(teamBoard.entries()).sort(
        (a, b) => b[1] - a[1],
      );
      const bestTeam = sortedT[0];
      if (bestTeam !== undefined) {
        const parts = bestTeam[0].split("::");
        if (
          (parts[0] !== undefined && playerKeys.includes(parts[0])) ||
          (parts[1] !== undefined && playerKeys.includes(parts[1]))
        ) {
          monthlyTeamTop1Months.push(ymKey);
        }
      }
    }
  }

  const evaluated: EvaluatedBadge[] = [];

  for (const def of BADGES_CATALOG) {
    let unlocked = false;
    let progressCurrent = 0;
    const progressTarget = def.targetValue;
    let progressLabel = `0 / ${progressTarget}`;
    let isEmptyCreatorSlot = false;
    let replacesCreatorSlot = false;
    let earnedCount = 0;
    let earnedMonths: string[] = [];

    if (def.id === "creator") {
      if (isCreator) {
        unlocked = true;
        progressCurrent = 1;
        progressLabel = "Fondateur @gastongast";
      } else {
        unlocked = false;
        progressCurrent = 0;
        isEmptyCreatorSlot = !creatorChallenge.unlockedOwnCreator;
        progressLabel = "Exclusif @gastongast";
      }
    } else if (def.id === "own-creator") {
      if (isCreator) {
        unlocked = false;
        progressCurrent = 0;
        progressLabel = "Défi réservé aux challengers";
      } else {
        progressCurrent = Math.min(
          OWN_CREATOR_STREAK_TARGET,
          creatorChallenge.bestStreakVsCreator,
        );
        unlocked = creatorChallenge.unlockedOwnCreator;
        replacesCreatorSlot = unlocked;
        if (unlocked) {
          progressLabel = "3 / 3 · Fondateur détrôné";
        } else {
          progressLabel = `${creatorChallenge.currentStreakVsCreator} / 3 de suite (meilleur : ${creatorChallenge.bestStreakVsCreator})`;
        }
      }
    } else if (def.id === "crown-gold") {
      unlocked = wonTournament;
      if (wonTournament) {
        progressCurrent = 1;
        progressLabel = "Champion";
      } else {
        progressCurrent = 0;
        progressLabel = "0 / 1 finale gagnée";
      }
    } else if (def.id === "crown-silver") {
      unlocked = reachedFinal;
      if (reachedFinal) {
        progressCurrent = 1;
        progressLabel = "Finaliste";
      } else {
        progressCurrent = 0;
        progressLabel = "0 / 1 finale";
      }
    } else if (def.id === "crown-bronze") {
      unlocked = reachedSemis;
      if (reachedSemis) {
        progressCurrent = 1;
        progressLabel = "Demi-finaliste";
      } else {
        progressCurrent = 0;
        progressLabel = "0 / 1 demi-finale";
      }
    } else if (def.id === "annual-champion") {
      earnedCount = annualChampionYears.length;
      earnedMonths = annualChampionYears;
      unlocked = earnedCount > 0;
      progressCurrent = earnedCount;
      if (earnedCount === 1) {
        progressLabel = `1× · ${earnedMonths[0]}`;
      } else if (earnedCount > 1) {
        progressLabel = `${earnedCount}× · ${earnedMonths.join(", ")}`;
      } else if (annualRank !== null) {
        progressLabel = `Actuel : #${annualRank} · Fin d'année`;
      } else {
        progressLabel = "Attribué en fin d'année";
      }
    } else if (def.id === "annual-team-top1") {
      earnedCount = annualTeamTop1Years.length;
      earnedMonths = annualTeamTop1Years;
      unlocked = earnedCount > 0;
      progressCurrent = earnedCount;
      if (earnedCount === 1) {
        progressLabel = `1× · ${earnedMonths[0]}`;
      } else if (earnedCount > 1) {
        progressLabel = `${earnedCount}× · ${earnedMonths.join(", ")}`;
      } else if (annualTeamRank !== null) {
        progressLabel = `Duo actuel : #${annualTeamRank} · Fin d'année`;
      } else {
        progressLabel = "Attribué en fin d'année";
      }
    } else if (def.id === "annual-top3") {
      earnedCount = annualTop3Years.length;
      earnedMonths = annualTop3Years;
      unlocked = earnedCount > 0;
      progressCurrent = earnedCount;
      if (earnedCount === 1) {
        progressLabel = `1× · ${earnedMonths[0]}`;
      } else if (earnedCount > 1) {
        progressLabel = `${earnedCount}× · ${earnedMonths.join(", ")}`;
      } else if (annualRank !== null) {
        progressLabel = `Actuel : #${annualRank} · Fin d'année`;
      } else {
        progressLabel = "Podium annuel (#1–#3)";
      }
    } else if (def.id === "annual-top5") {
      earnedCount = annualTop5Years.length;
      earnedMonths = annualTop5Years;
      unlocked = earnedCount > 0;
      progressCurrent = earnedCount;
      if (earnedCount === 1) {
        progressLabel = `1× · ${earnedMonths[0]}`;
      } else if (earnedCount > 1) {
        progressLabel = `${earnedCount}× · ${earnedMonths.join(", ")}`;
      } else if (annualRank !== null) {
        progressLabel = `Actuel : #${annualRank} · Fin d'année`;
      } else {
        progressLabel = "Top 5 annuel (#1–#5)";
      }
    } else if (def.id === "monthly-top1") {
      earnedCount = monthlyTop1Months.length;
      earnedMonths = monthlyTop1Months.map(formatFrenchMonthLabel);
      unlocked = earnedCount > 0;
      progressCurrent = earnedCount;
      if (earnedCount === 1) {
        progressLabel = `1× · ${earnedMonths[0]}`;
      } else if (earnedCount > 1) {
        progressLabel = `${earnedCount}× · ${formatShortFrenchMonths(monthlyTop1Months)}`;
      } else {
        progressLabel = "Calculé en fin de mois";
      }
    } else if (def.id === "monthly-team-top1") {
      earnedCount = monthlyTeamTop1Months.length;
      earnedMonths = monthlyTeamTop1Months.map(formatFrenchMonthLabel);
      unlocked = earnedCount > 0;
      progressCurrent = earnedCount;
      if (earnedCount === 1) {
        progressLabel = `1× · ${earnedMonths[0]}`;
      } else if (earnedCount > 1) {
        progressLabel = `${earnedCount}× · ${formatShortFrenchMonths(monthlyTeamTop1Months)}`;
      } else {
        progressLabel = "Calculé en fin de mois";
      }
    } else if (def.id === "monthly-top3") {
      earnedCount = monthlyTop3Months.length;
      earnedMonths = monthlyTop3Months.map(formatFrenchMonthLabel);
      unlocked = earnedCount > 0;
      progressCurrent = earnedCount;
      if (earnedCount === 1) {
        progressLabel = `1× · ${earnedMonths[0]}`;
      } else if (earnedCount > 1) {
        progressLabel = `${earnedCount}× · ${formatShortFrenchMonths(monthlyTop3Months)}`;
      } else {
        progressLabel = "Calculé en fin de mois";
      }
    } else if (def.id === "monthly-top10") {
      earnedCount = monthlyTop10Months.length;
      earnedMonths = monthlyTop10Months.map(formatFrenchMonthLabel);
      unlocked = earnedCount > 0;
      progressCurrent = earnedCount;
      if (earnedCount === 1) {
        progressLabel = `1× · ${earnedMonths[0]}`;
      } else if (earnedCount > 1) {
        progressLabel = `${earnedCount}× · ${formatShortFrenchMonths(monthlyTop10Months)}`;
      } else {
        progressLabel = "Calculé en fin de mois";
      }
    } else if (def.id === "annual-top10") {
      earnedCount = annualTop10Years.length;
      earnedMonths = annualTop10Years;
      unlocked = earnedCount > 0;
      progressCurrent = earnedCount;
      if (earnedCount === 1) {
        progressLabel = `1× · ${earnedMonths[0]}`;
      } else if (earnedCount > 1) {
        progressLabel = `${earnedCount}× · ${earnedMonths.join(", ")}`;
      } else if (annualRank !== null) {
        progressLabel = `Actuel : #${annualRank} · Fin d'année`;
      } else {
        progressLabel = "Attribué en fin d'année";
      }
    } else if (
      def.id === "mastery-winstreak" ||
      def.id.startsWith("mastery-winstreak-")
    ) {
      progressCurrent = Math.min(progressTarget, bestWinStreak);
      unlocked = bestWinStreak >= progressTarget;
      if (unlocked) {
        progressLabel = `Record : ${bestWinStreak} d'affilée`;
      } else {
        progressLabel = `Max : ${bestWinStreak} / ${progressTarget} d'affilée`;
      }
    } else if (def.id === "seniority-2024") {
      if (resolvedPromo === "3A+") {
        unlocked = true;
      } else if (resolvedPromo === "1A" || resolvedPromo === "2A") {
        unlocked = false;
      } else {
        unlocked = yearsPlayed.has(2024);
      }
      if (unlocked) {
        progressCurrent = 1;
        progressLabel = "Édition 2024";
      } else {
        progressCurrent = 0;
        progressLabel = "Non débloqué";
      }
    } else if (def.id === "seniority-2025") {
      if (isCreator) {
        unlocked = true;
      } else if (resolvedPromo === "1A") {
        unlocked = false;
      } else if (resolvedPromo === "2A" || resolvedPromo === "3A+") {
        unlocked = true;
      } else {
        unlocked = yearsPlayed.has(2025);
      }
      if (unlocked) {
        progressCurrent = 1;
        progressLabel = "Édition 2025";
      } else {
        progressCurrent = 0;
        progressLabel = "Non débloqué";
      }
    } else if (def.id === "seniority-2026") {
      unlocked = isCreator || yearsPlayed.has(2026);
      if (unlocked) {
        progressCurrent = 1;
        progressLabel = "Édition 2026";
      } else {
        progressCurrent = 0;
        progressLabel = "0 / 1 partie en 2026";
      }
    } else if (def.id === "seniority-veteran") {
      progressCurrent = Math.min(progressTarget, completedMatches);
      unlocked = completedMatches >= progressTarget;
      progressLabel = `${completedMatches} / ${progressTarget} matchs`;
    } else if (def.id === "mastery-capot") {
      progressCurrent = Math.min(progressTarget, capotCount);
      unlocked = capotCount >= progressTarget;
      progressLabel = `${capotCount} / ${progressTarget} capots`;
    } else if (def.id === "mastery-generale") {
      progressCurrent = Math.min(progressTarget, generaleCount);
      unlocked = generaleCount >= progressTarget;
      progressLabel = `${generaleCount} / ${progressTarget} générale`;
    } else if (def.id === "mastery-coinche") {
      progressCurrent = Math.min(progressTarget, coincheCount);
      unlocked = coincheCount >= progressTarget;
      progressLabel = `${coincheCount} / ${progressTarget} coinches`;
    } else if (def.id === "mastery-duo") {
      progressCurrent = Math.min(progressTarget, bestPartnerGames);
      unlocked = bestPartnerGames >= progressTarget;
      progressLabel = `${bestPartnerGames} / ${progressTarget} matchs en duo`;
    } else if (def.id === "mastery-night-owl") {
      progressCurrent = Math.min(progressTarget, nightOwlCount);
      unlocked = nightOwlCount >= progressTarget;
      progressLabel = `${nightOwlCount} / ${progressTarget} nuit`;
    } else if (def.id === "mastery-clean") {
      progressCurrent = Math.min(progressTarget, bestCleanStreak);
      unlocked = bestCleanStreak >= progressTarget;
      progressLabel = `${bestCleanStreak} / ${progressTarget} propres`;
    } else if (def.id === "secret-fanny") {
      progressCurrent = Math.min(progressTarget, fannyCount);
      unlocked = fannyCount >= progressTarget;
      if (unlocked) {
        progressLabel = `Secret débloqué · ${fannyCount} fanny`;
      } else {
        progressLabel = "Secret";
      }
    } else if (def.id === "secret-remontada") {
      progressCurrent = Math.min(progressTarget, remontadaCount);
      unlocked = remontadaCount >= progressTarget;
      if (unlocked) {
        progressLabel = `Secret débloqué · ${remontadaCount}×`;
      } else {
        progressLabel = "Secret";
      }
    } else if (def.id === "secret-surcoinche") {
      progressCurrent = Math.min(progressTarget, surcoincheWinCount);
      unlocked = surcoincheWinCount >= progressTarget;
      if (unlocked) {
        progressLabel = `Secret débloqué · ${surcoincheWinCount}×`;
      } else {
        progressLabel = "Secret";
      }
    } else if (def.id === "secret-giant-slayer") {
      if (beatCurrentLeader) {
        unlocked = true;
        progressCurrent = 1;
        progressLabel = "Secret débloqué · #1 battu";
      } else {
        unlocked = false;
        progressCurrent = 0;
        progressLabel = "Secret";
      }
    } else if (def.id === "secret-photo-finish") {
      progressCurrent = Math.min(progressTarget, photoFinishCount);
      unlocked = photoFinishCount >= progressTarget;
      if (unlocked) {
        progressLabel = `Secret débloqué · ${photoFinishCount}×`;
      } else {
        progressLabel = "Secret";
      }
    } else if (def.id === "secret-marathon") {
      progressCurrent = Math.min(progressTarget, maxGamesSameDay);
      unlocked = maxGamesSameDay >= progressTarget;
      if (unlocked) {
        progressLabel = `Secret débloqué · ${maxGamesSameDay} matchs/jour`;
      } else {
        progressLabel = "Secret";
      }
    } else if (def.id === "secret-cameleon") {
      const diffWinners = winningPartnerKeys.size;
      progressCurrent = Math.min(progressTarget, diffWinners);
      unlocked = diffWinners >= progressTarget;
      if (unlocked) {
        progressLabel = `Secret débloqué · ${diffWinners} partenaires`;
      } else {
        progressLabel = "Secret";
      }
    } else if (def.id === "secret-overkill") {
      progressCurrent = Math.min(progressTarget, overkillCount);
      unlocked = overkillCount >= progressTarget;
      if (unlocked) {
        progressLabel = `Secret débloqué · ${overkillCount}×`;
      } else {
        progressLabel = "Secret";
      }
    }

    evaluated.push({
      definition: def,
      unlocked,
      progressCurrent,
      progressTarget,
      progressLabel,
      earnedCount,
      earnedMonths,
      isEmptyCreatorSlot,
      replacesCreatorSlot,
    });
  }

  // Slot principal Createur : Creator pour gastongast, Own Creator si debloque, sinon slot vide Creator
  let creatorItem: EvaluatedBadge | null = null;
  let ownCreatorItem: EvaluatedBadge | null = null;
  for (const item of evaluated) {
    if (item.definition.id === "creator") {
      creatorItem = item;
    } else if (item.definition.id === "own-creator") {
      ownCreatorItem = item;
    }
  }

  let featuredCreatorSlot = evaluated[0] as EvaluatedBadge;
  if (creatorItem !== null) {
    featuredCreatorSlot = creatorItem;
  }
  if (!isCreator && ownCreatorItem !== null && ownCreatorItem.unlocked) {
    featuredCreatorSlot = ownCreatorItem;
  }

  let publicUnlockedCount = 0;
  let secretUnlockedCount = 0;
  let publicTotalCount = 0;
  for (const item of evaluated) {
    if (item.definition.secret === true) {
      if (item.unlocked) {
        secretUnlockedCount += 1;
      }
    } else {
      publicTotalCount += 1;
      if (item.unlocked) {
        publicUnlockedCount += 1;
      }
    }
  }

  return {
    isCreator,
    creatorChallenge,
    featuredCreatorSlot,
    badges: evaluated,
    publicUnlockedCount,
    secretUnlockedCount,
    unlockedCount: publicUnlockedCount + secretUnlockedCount,
    totalCount: publicTotalCount,
  };
}
