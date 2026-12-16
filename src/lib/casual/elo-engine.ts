export const INITIAL_ELO_RATING = 1000;
export const ELO_BEGINNER_LOSS_SOFTENING = 0.75;
export const ELO_CHESS_SCALE = 400;

// Probabilite de victoire attendue facon echecs (courbe FIDE base 400, bornes [4 %, 96 %])
export function computeExpectedEloScore(
  ratingSelf: number,
  ratingOpponent: number,
): number {
  const raw =
    1 / (1 + Math.pow(10, (ratingOpponent - ratingSelf) / ELO_CHESS_SCALE));
  return Math.min(0.96, Math.max(0.04, raw));
}

// Paliers d'ecart legers et symetriques (somme nulle, aucune inflation de trophees)
export function getEloMarginTier(
  scoreA: number,
  scoreB: number,
): { multiplier: number; label: string } {
  const maxScore = Math.max(scoreA, scoreB, 500);
  const normalizedDiff = (Math.abs(scoreA - scoreB) * 1000) / maxScore;
  if (normalizedDiff < 100) {
    return { multiplier: 0.9, label: "Victoire serrée (×0.9)" };
  }
  if (normalizedDiff < 300) {
    return { multiplier: 1, label: "Victoire nette (×1)" };
  }
  if (normalizedDiff < 600) {
    return { multiplier: 1.1, label: "Large victoire (×1.1)" };
  }
  return { multiplier: 1.15, label: "Écrasement (×1.15 max)" };
}

// Vrai Elo 2v2 facon echecs : somme nulle des 1000 Elo, amorti -25 % uniquement sous 1000 Elo
export function computeEloMatchDeltas(params: {
  teamAElo: number;
  teamBElo: number;
  scoreA: number;
  scoreB: number;
  winnerSide: "team_a" | "team_b";
  isTournament: boolean;
  isFinal: boolean;
  sameQuartetGameNumber?: number;
}): {
  countsWinLoss: boolean;
  deltaA: number;
  deltaB: number;
} {
  const maxScore = Math.max(params.scoreA, params.scoreB);
  const countsWinLoss = params.isTournament || maxScore >= 500;
  if (!countsWinLoss) {
    return { countsWinLoss: false, deltaA: 0, deltaB: 0 };
  }

  let kFactor = 32;
  if (params.isTournament) {
    if (params.isFinal) {
      kFactor = 80;
    } else {
      kFactor = 64;
    }
  } else if (maxScore < 1000) {
    kFactor = 16;
  }

  const marginMultiplier = getEloMarginTier(
    params.scoreA,
    params.scoreB,
  ).multiplier;

  const expectedA = computeExpectedEloScore(params.teamAElo, params.teamBElo);
  const expectedB = 1 - expectedA;

  const repeatIndex = params.sameQuartetGameNumber ?? 1;

  if (params.winnerSide === "team_a") {
    const rawDelta = Math.max(
      1,
      Math.round(kFactor * (1 - expectedA) * marginMultiplier),
    );
    let gainA = rawDelta;
    let lossB = rawDelta;
    if (params.teamBElo < INITIAL_ELO_RATING) {
      lossB = Math.max(1, Math.round(rawDelta * ELO_BEGINNER_LOSS_SOFTENING));
    }
    if (!params.isTournament) {
      if (repeatIndex === 3) {
        gainA = Math.round(gainA / 2);
      } else if (repeatIndex >= 4) {
        gainA = 0;
      }
    }
    return { countsWinLoss: true, deltaA: gainA, deltaB: -lossB };
  }

  const rawDelta = Math.max(
    1,
    Math.round(kFactor * (1 - expectedB) * marginMultiplier),
  );
  let gainB = rawDelta;
  let lossA = rawDelta;
  if (params.teamAElo < INITIAL_ELO_RATING) {
    lossA = Math.max(1, Math.round(rawDelta * ELO_BEGINNER_LOSS_SOFTENING));
  }
  if (!params.isTournament) {
    if (repeatIndex === 3) {
      gainB = Math.round(gainB / 2);
    } else if (repeatIndex >= 4) {
      gainB = 0;
    }
  }
  return { countsWinLoss: true, deltaA: -lossA, deltaB: gainB };
}
