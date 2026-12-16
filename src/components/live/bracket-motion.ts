import type { LiveBracketMatchView } from "@/components/live/types";
import type { BracketAdvancePayload } from "@/components/live/moments/types";

export const MATCH_POINT_RATIO = 0.9;

export interface MatchProgressMetrics {
  ratioA: number;
  ratioB: number;
  percentA: number;
  percentB: number;
  isMatchPointA: boolean;
  isMatchPointB: boolean;
  isAnyMatchPoint: boolean;
}

export interface RepechageMatchupInfo {
  matchId: string;
  repechageSide: "a" | "b";
  repechageTeamId: string;
  repechageName: string;
  repechageNickname: string | null;
  opponentName: string;
  opponentNickname: string | null;
  seedRepechage: number | null;
  seedOpponent: number | null;
  tableNumber: number | null;
}

// Calcule les ratios de progression et la detection "balle de match" (>= 90% du score cible)
export function computeMatchProgress(
  match: LiveBracketMatchView,
): MatchProgressMetrics {
  const target = Math.max(1, match.node.targetScore);
  const ratioA = Math.max(0, Math.min(1, match.scoreTeamA / target));
  const ratioB = Math.max(0, Math.min(1, match.scoreTeamB / target));

  const isLive = match.status === "in_progress";
  const isMatchPointA = isLive && ratioA >= MATCH_POINT_RATIO;
  const isMatchPointB = isLive && ratioB >= MATCH_POINT_RATIO;

  return {
    ratioA,
    ratioB,
    percentA: Math.round(ratioA * 100),
    percentB: Math.round(ratioB * 100),
    isMatchPointA,
    isMatchPointB,
    isAnyMatchPoint: isMatchPointA || isMatchPointB,
  };
}

// Trouve le duel du repeche (par teamId ou par plus haut numero de tete de serie en 8es/quarts)
export function findRepechageMatchup(
  matches: LiveBracketMatchView[],
  repechageTeamIds: string[],
): RepechageMatchupInfo | null {
  if (matches.length === 0) {
    return null;
  }

  for (const teamId of repechageTeamIds) {
    for (const m of matches) {
      if (m.node.teamAId === teamId) {
        return {
          matchId: m.node.tempId,
          repechageSide: "a",
          repechageTeamId: teamId,
          repechageName: m.teamAPlayers ?? m.teamAName,
          repechageNickname: m.teamANickname ?? null,
          opponentName: m.teamBPlayers ?? m.teamBName,
          opponentNickname: m.teamBNickname ?? null,
          seedRepechage: m.node.seedA,
          seedOpponent: m.node.seedB,
          tableNumber: m.node.tableNumber,
        };
      }
      if (m.node.teamBId === teamId) {
        return {
          matchId: m.node.tempId,
          repechageSide: "b",
          repechageTeamId: teamId,
          repechageName: m.teamBPlayers ?? m.teamBName,
          repechageNickname: m.teamBNickname ?? null,
          opponentName: m.teamAPlayers ?? m.teamAName,
          opponentNickname: m.teamANickname ?? null,
          seedRepechage: m.node.seedB,
          seedOpponent: m.node.seedA,
          tableNumber: m.node.tableNumber,
        };
      }
    }
  }

  // Repli deterministe : la derniere tete de serie du premier tour (ex. #16 en 8es)
  let fallbackMatch: LiveBracketMatchView | null = null;
  let fallbackSide: "a" | "b" = "b";
  let highestSeed = -1;

  for (const m of matches) {
    if (m.node.phase !== "round_of_16" && m.node.phase !== "quarterfinals") {
      continue;
    }
    if (
      m.node.seedA !== null &&
      m.node.teamAId !== null &&
      m.node.seedA > highestSeed
    ) {
      highestSeed = m.node.seedA;
      fallbackMatch = m;
      fallbackSide = "a";
    }
    if (
      m.node.seedB !== null &&
      m.node.teamBId !== null &&
      m.node.seedB > highestSeed
    ) {
      highestSeed = m.node.seedB;
      fallbackMatch = m;
      fallbackSide = "b";
    }
  }

  if (fallbackMatch === null) {
    return null;
  }

  if (fallbackSide === "a" && fallbackMatch.node.teamAId !== null) {
    return {
      matchId: fallbackMatch.node.tempId,
      repechageSide: "a",
      repechageTeamId: fallbackMatch.node.teamAId,
      repechageName: fallbackMatch.teamAPlayers ?? fallbackMatch.teamAName,
      repechageNickname: fallbackMatch.teamANickname ?? null,
      opponentName: fallbackMatch.teamBPlayers ?? fallbackMatch.teamBName,
      opponentNickname: fallbackMatch.teamBNickname ?? null,
      seedRepechage: fallbackMatch.node.seedA,
      seedOpponent: fallbackMatch.node.seedB,
      tableNumber: fallbackMatch.node.tableNumber,
    };
  }

  if (fallbackMatch.node.teamBId !== null) {
    return {
      matchId: fallbackMatch.node.tempId,
      repechageSide: "b",
      repechageTeamId: fallbackMatch.node.teamBId,
      repechageName: fallbackMatch.teamBPlayers ?? fallbackMatch.teamBName,
      repechageNickname: fallbackMatch.teamBNickname ?? null,
      opponentName: fallbackMatch.teamAPlayers ?? fallbackMatch.teamAName,
      opponentNickname: fallbackMatch.teamANickname ?? null,
      seedRepechage: fallbackMatch.node.seedB,
      seedOpponent: fallbackMatch.node.seedA,
      tableNumber: fallbackMatch.node.tableNumber,
    };
  }

  return null;
}

// Detecte les matchs qui viennent tout juste de se terminer (ordre deterministe par slot)
export function detectNewlyCompletedMatches(
  previousMatches: LiveBracketMatchView[],
  currentMatches: LiveBracketMatchView[],
): BracketAdvancePayload[] {
  const prevMap = new Map<string, LiveBracketMatchView>();
  for (const prev of previousMatches) {
    prevMap.set(prev.node.tempId, prev);
  }

  const finished: BracketAdvancePayload[] = [];
  const sortedCurrent = [...currentMatches].sort((a, b) => {
    if (a.node.roundNumber !== b.node.roundNumber) {
      return a.node.roundNumber - b.node.roundNumber;
    }
    return a.node.bracketSlot - b.node.bracketSlot;
  });

  for (const curr of sortedCurrent) {
    const winnerId = curr.winnerTeamId;
    const isNowDone =
      (curr.status === "completed" || curr.status === "forfeit") &&
      winnerId !== null;
    if (!isNowDone || winnerId === null) {
      continue;
    }

    const prev = prevMap.get(curr.node.tempId);
    if (prev === undefined) {
      continue;
    }
    const wasAlreadyDone =
      (prev.status === "completed" || prev.status === "forfeit") &&
      prev.winnerTeamId !== null;
    if (wasAlreadyDone) {
      continue;
    }

    let winnerName = curr.teamAPlayers ?? curr.teamAName;
    let winnerNickname = curr.teamANickname ?? null;
    let loserName = curr.teamBPlayers ?? curr.teamBName;
    let scoreLabel = `${curr.scoreTeamA} – ${curr.scoreTeamB}`;

    if (curr.winnerTeamId === curr.node.teamBId) {
      winnerName = curr.teamBPlayers ?? curr.teamBName;
      winnerNickname = curr.teamBNickname ?? null;
      loserName = curr.teamAPlayers ?? curr.teamAName;
      scoreLabel = `${curr.scoreTeamB} – ${curr.scoreTeamA}`;
    }

    finished.push({
      matchId: curr.node.tempId,
      winnerTeamId: winnerId,
      winnerName,
      winnerNickname,
      loserName,
      scoreLabel,
      nextMatchId: curr.node.nextMatchTempId,
      nextMatchSlot: curr.node.nextMatchSlot,
    });
  }

  return finished;
}

// Avance un match de demo en cours jusqu'a sa victoire et propage le gagnant au tour suivant
export function advanceDemoBracketMatch(
  matches: LiveBracketMatchView[],
  targetMatchId?: string,
): {
  nextMatches: LiveBracketMatchView[];
  advance: BracketAdvancePayload | null;
} {
  let chosen: LiveBracketMatchView | undefined;
  if (targetMatchId !== undefined) {
    chosen = matches.find(
      (m) =>
        m.node.tempId === targetMatchId &&
        m.status !== "completed" &&
        m.status !== "forfeit" &&
        m.node.teamAId !== null &&
        m.node.teamBId !== null,
    );
  }
  if (chosen === undefined) {
    chosen = matches.find(
      (m) =>
        m.status === "in_progress" &&
        m.node.teamAId !== null &&
        m.node.teamBId !== null,
    );
  }
  if (chosen === undefined) {
    chosen = matches.find(
      (m) =>
        m.status === "pending" &&
        m.node.teamAId !== null &&
        m.node.teamBId !== null,
    );
  }
  if (chosen === undefined) {
    return { nextMatches: matches, advance: null };
  }

  const target = chosen.node.targetScore;
  let winnerIsA = chosen.scoreTeamA >= chosen.scoreTeamB;
  if (chosen.scoreTeamA === 0 && chosen.scoreTeamB === 0) {
    winnerIsA = chosen.node.bracketSlot % 2 === 1;
  }

  let finalScoreA = chosen.scoreTeamA;
  let finalScoreB = chosen.scoreTeamB;
  if (winnerIsA) {
    finalScoreA = Math.max(target + 20, chosen.scoreTeamA + 90);
    if (finalScoreB === 0) {
      finalScoreB = Math.round(target * 0.68);
    }
  } else {
    finalScoreB = Math.max(target + 20, chosen.scoreTeamB + 90);
    if (finalScoreA === 0) {
      finalScoreA = Math.round(target * 0.72);
    }
  }

  let winnerTeamId = chosen.node.teamAId;
  let winnerName = chosen.teamAName;
  let winnerPlayers = chosen.teamAPlayers ?? chosen.teamAName;
  let winnerNickname = chosen.teamANickname ?? null;
  let winnerSeed = chosen.node.seedA;
  let loserPlayers = chosen.teamBPlayers ?? chosen.teamBName;
  let scoreLabel = `${finalScoreA} – ${finalScoreB}`;

  if (!winnerIsA) {
    winnerTeamId = chosen.node.teamBId;
    winnerName = chosen.teamBName;
    winnerPlayers = chosen.teamBPlayers ?? chosen.teamBName;
    winnerNickname = chosen.teamBNickname ?? null;
    winnerSeed = chosen.node.seedB;
    loserPlayers = chosen.teamAPlayers ?? chosen.teamAName;
    scoreLabel = `${finalScoreB} – ${finalScoreA}`;
  }

  if (winnerTeamId === null) {
    return { nextMatches: matches, advance: null };
  }

  const chosenId = chosen.node.tempId;
  const nextId = chosen.node.nextMatchTempId;
  const nextSlot = chosen.node.nextMatchSlot;

  const nextMatches = matches.map((m) => {
    if (m.node.tempId === chosenId) {
      return {
        ...m,
        scoreTeamA: finalScoreA,
        scoreTeamB: finalScoreB,
        status: "completed" as const,
        winnerTeamId,
        node: {
          ...m.node,
          winnerTeamId,
        },
      };
    }

    if (nextId !== null && m.node.tempId === nextId && nextSlot !== null) {
      if (nextSlot === "team_a") {
        const bothReady = m.node.teamBId !== null;
        let nextStatus = m.status;
        if (bothReady && m.status === "pending") {
          nextStatus = "in_progress";
        }
        return {
          ...m,
          teamAName: winnerName,
          teamAPlayers: winnerPlayers,
          teamANickname: winnerNickname,
          status: nextStatus,
          node: {
            ...m.node,
            teamAId: winnerTeamId,
            seedA: winnerSeed,
          },
        };
      }
      const bothReady = m.node.teamAId !== null;
      let nextStatus = m.status;
      if (bothReady && m.status === "pending") {
        nextStatus = "in_progress";
      }
      return {
        ...m,
        teamBName: winnerName,
        teamBPlayers: winnerPlayers,
        teamBNickname: winnerNickname,
        status: nextStatus,
        node: {
          ...m.node,
          teamBId: winnerTeamId,
          seedB: winnerSeed,
        },
      };
    }

    return m;
  });

  return {
    nextMatches,
    advance: {
      matchId: chosenId,
      winnerTeamId,
      winnerName: winnerPlayers,
      winnerNickname,
      loserName: loserPlayers,
      scoreLabel,
      nextMatchId: nextId,
      nextMatchSlot: nextSlot,
    },
  };
}
