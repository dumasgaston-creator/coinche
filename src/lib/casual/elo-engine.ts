export const INITIAL_ELO_RATING = 1000;
export const ELO_COINCHE_SCALE = 550;
export const ELO_BEGINNER_LOSS_SOFTENING = 0.75;
export const ELO_MIXED_DUO_GAP = 120;
export const ELO_MIXED_DUO_CARRY_SHIELD = 0.72;
export const ELO_STACKED_DUO_MIN_RATING = 1080;
export const ELO_STACKED_DUO_ADVANTAGE = 50;
export const ELO_STACKED_DUO_WIN_FACTOR = 0.7;
export const ELO_STACKED_DUO_LOSS_FACTOR = 1.3;

// Probabilite attendue adaptee a la variance de la coinche (echelle 550, bornes 12 % - 88 %)
export function computeExpectedEloScore(
  ratingSelf: number,
  ratingOpponent: number,
): number {
  const raw =
    1 / (1 + Math.pow(10, (ratingOpponent - ratingSelf) / ELO_COINCHE_SCALE));
  return Math.min(0.88, Math.max(0.12, raw));
}

// Paliers d'ecart legers et symetriques (somme nulle, aucune inflation de trophees)
export function getEloMarginTier(
  scoreA: number,
  scoreB: number,
): { multiplier: number; label: string } {
  const maxScore = Math.max(scoreA, scoreB, 500);
  const normalizedDiff = (Math.abs(scoreA - scoreB) * 1000) / maxScore;
  if (normalizedDiff < 100) {
    return { multiplier: 0.92, label: "Victoire serrée (×0.92)" };
  }
  if (normalizedDiff < 300) {
    return { multiplier: 1, label: "Victoire nette (×1)" };
  }
  if (normalizedDiff < 600) {
    return { multiplier: 1.08, label: "Large victoire (×1.08)" };
  }
  return { multiplier: 1.12, label: "Écrasement (×1.12 max)" };
}

function isStackedStrongDuo(
  players: [number, number],
  teamAvg: number,
  oppAvg: number,
): boolean {
  const minPlayer = Math.min(players[0], players[1]);
  return (
    minPlayer >= ELO_STACKED_DUO_MIN_RATING &&
    teamAvg - oppAvg >= ELO_STACKED_DUO_ADVANTAGE
  );
}

function computeIndividualWinDelta(params: {
  baseDelta: number;
  players: [number, number];
  teamAvg: number;
  oppAvg: number;
  isTournament: boolean;
  repeatIndex: number;
}): [number, number] {
  let factor = 1;
  if (isStackedStrongDuo(params.players, params.teamAvg, params.oppAvg)) {
    factor = ELO_STACKED_DUO_WIN_FACTOR;
  }

  let gain = Math.max(1, Math.round(params.baseDelta * factor));
  if (!params.isTournament) {
    if (params.repeatIndex === 3) {
      gain = Math.round(gain / 2);
    } else if (params.repeatIndex >= 4) {
      gain = 0;
    }
  }
  return [gain, gain];
}

function computeIndividualLossDeltas(params: {
  baseDelta: number;
  players: [number, number];
  teamAvg: number;
  oppAvg: number;
}): [number, number] {
  const stacked = isStackedStrongDuo(
    params.players,
    params.teamAvg,
    params.oppAvg,
  );

  const computeForOne = (selfElo: number, partnerElo: number): number => {
    let factor = 1;
    if (stacked) {
      // Deux forts ensemble qui perdent contre moins forts : vraie sanction
      factor = ELO_STACKED_DUO_LOSS_FACTOR;
    } else if (selfElo - partnerElo >= ELO_MIXED_DUO_GAP) {
      // Un fort qui joue avec un joueur beaucoup plus faible : bouclier anti-penalite
      factor = ELO_MIXED_DUO_CARRY_SHIELD;
    } else if (selfElo < INITIAL_ELO_RATING) {
      // Amorti debutant uniquement sous 1000 Elo
      factor = ELO_BEGINNER_LOSS_SOFTENING;
    }
    return -Math.max(1, Math.round(params.baseDelta * factor));
  };

  return [
    computeForOne(params.players[0], params.players[1]),
    computeForOne(params.players[1], params.players[0]),
  ];
}

// Elo 2v2 equilibre coinche :
// - Variance maitrisee (/550, 12%-88%), somme nulle sur matchs equilibres
// - Fort + nul : le fort est protege en cas de defaite (x0.72)
// - Deux forts ensemble contre plus faibles : gain reduit (x0.70), defaite sanctionnee (x1.30)
// - Debutant < 1000 : perte adoucie (x0.75)
export function computeEloMatchDeltas(params: {
  teamAElo: number;
  teamBElo: number;
  teamAPlayers?: [number, number];
  teamBPlayers?: [number, number];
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
  playerDeltasA: [number, number];
  playerDeltasB: [number, number];
} {
  const maxScore = Math.max(params.scoreA, params.scoreB);
  const countsWinLoss = params.isTournament || maxScore >= 500;
  if (!countsWinLoss) {
    return {
      countsWinLoss: false,
      deltaA: 0,
      deltaB: 0,
      playerDeltasA: [0, 0],
      playerDeltasB: [0, 0],
    };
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

  const playersA: [number, number] = params.teamAPlayers ?? [
    params.teamAElo,
    params.teamAElo,
  ];
  const playersB: [number, number] = params.teamBPlayers ?? [
    params.teamBElo,
    params.teamBElo,
  ];

  const expectedA = computeExpectedEloScore(params.teamAElo, params.teamBElo);
  const expectedB = 1 - expectedA;
  const repeatIndex = params.sameQuartetGameNumber ?? 1;

  if (params.winnerSide === "team_a") {
    const baseDelta = Math.max(
      1,
      Math.round(kFactor * (1 - expectedA) * marginMultiplier),
    );
    const playerDeltasA = computeIndividualWinDelta({
      baseDelta,
      players: playersA,
      teamAvg: params.teamAElo,
      oppAvg: params.teamBElo,
      isTournament: params.isTournament,
      repeatIndex,
    });
    const playerDeltasB = computeIndividualLossDeltas({
      baseDelta,
      players: playersB,
      teamAvg: params.teamBElo,
      oppAvg: params.teamAElo,
    });
    const deltaA = Math.round((playerDeltasA[0] + playerDeltasA[1]) / 2);
    const deltaB = Math.round((playerDeltasB[0] + playerDeltasB[1]) / 2);
    return {
      countsWinLoss: true,
      deltaA,
      deltaB,
      playerDeltasA,
      playerDeltasB,
    };
  }

  const baseDelta = Math.max(
    1,
    Math.round(kFactor * (1 - expectedB) * marginMultiplier),
  );
  const playerDeltasB = computeIndividualWinDelta({
    baseDelta,
    players: playersB,
    teamAvg: params.teamBElo,
    oppAvg: params.teamAElo,
    isTournament: params.isTournament,
    repeatIndex,
  });
  const playerDeltasA = computeIndividualLossDeltas({
    baseDelta,
    players: playersA,
    teamAvg: params.teamAElo,
    oppAvg: params.teamBElo,
  });
  const deltaA = Math.round((playerDeltasA[0] + playerDeltasA[1]) / 2);
  const deltaB = Math.round((playerDeltasB[0] + playerDeltasB[1]) / 2);
  return {
    countsWinLoss: true,
    deltaA,
    deltaB,
    playerDeltasA,
    playerDeltasB,
  };
}
