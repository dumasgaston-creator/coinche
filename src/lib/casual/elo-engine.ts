export const INITIAL_ELO_RATING = 1000;
export const ELO_COINCHE_SCALE = 550;
export const ELO_BEGINNER_LOSS_SOFTENING = 0.75;
export const ELO_MIXED_DUO_GAP = 75;
export const ELO_MIXED_DUO_CARRY_SHIELD = 0.72;
export const ELO_STACKED_DUO_MIN_RATING = 1080;
export const ELO_STACKED_DUO_WINS_FLOOR = 3;
export const ELO_STACKED_DUO_WINS_RATIO = 0.55;
export const ELO_STACKED_DUO_ELO_FLOOR_WITH_WINS = 1030;
export const ELO_STACKED_DUO_ADVANTAGE = 35;
export const ELO_STACKED_DUO_WINS_ADVANTAGE = 2;
export const ELO_STACKED_DUO_WIN_FACTOR = 0.7;
export const ELO_STACKED_DUO_LOSS_FACTOR = 1.3;
export const ELO_BAR_K_PER_1000 = 32;
export const ELO_BAR_K_MAX = 48;
export const ELO_TOURNAMENT_K_PER_1000 = 80;
export const ELO_TOURNAMENT_K_MAX = 120;

// Calcule K selon la longueur du match : racine carree plafonnee au BAR (max 48 < tournoi), proportionnel en tournoi
export function computeMatchKFactor(params: {
  maxScore: number;
  isTournament: boolean;
  isFinal: boolean;
}): number {
  if (!params.isTournament && params.maxScore < 500) {
    return 0;
  }
  if (params.isTournament) {
    const effectiveScore = Math.max(500, params.maxScore);
    let baseK = Math.round(
      (ELO_TOURNAMENT_K_PER_1000 * effectiveScore) / 1000,
    );
    if (params.isFinal && baseK < ELO_TOURNAMENT_K_PER_1000) {
      baseK = ELO_TOURNAMENT_K_PER_1000;
    }
    return Math.min(ELO_TOURNAMENT_K_MAX, Math.max(40, baseK));
  }

  const barK = Math.round(
    ELO_BAR_K_PER_1000 * Math.sqrt(params.maxScore / 1000),
  );
  return Math.min(ELO_BAR_K_MAX, Math.max(16, barK));
}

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

// Detecte un "fort" selon son Elo ET le niveau reel de victoires des premiers du classement
function isStrongPlayer(
  playerElo: number,
  playerWins: number | null,
  leaderMaxWins: number,
): boolean {
  if (playerElo >= ELO_STACKED_DUO_MIN_RATING) {
    return true;
  }
  if (playerWins === null) {
    return false;
  }
  const topWinsThreshold = Math.max(
    ELO_STACKED_DUO_WINS_FLOOR,
    Math.round(leaderMaxWins * ELO_STACKED_DUO_WINS_RATIO),
  );
  return (
    playerWins >= topWinsThreshold &&
    playerElo >= ELO_STACKED_DUO_ELO_FLOOR_WITH_WINS
  );
}

function isStackedStrongDuo(params: {
  players: [number, number];
  playerWins: [number, number] | null;
  oppWins: [number, number] | null;
  teamAvg: number;
  oppAvg: number;
  leaderMaxWins: number;
}): boolean {
  let w0: number | null = null;
  let w1: number | null = null;
  if (params.playerWins !== null) {
    w0 = params.playerWins[0];
    w1 = params.playerWins[1];
  }

  const bothStrong =
    isStrongPlayer(params.players[0], w0, params.leaderMaxWins) &&
    isStrongPlayer(params.players[1], w1, params.leaderMaxWins);
  if (!bothStrong) {
    return false;
  }

  const hasEloAdvantage =
    params.teamAvg - params.oppAvg >= ELO_STACKED_DUO_ADVANTAGE;
  let hasWinsAdvantage = false;
  if (params.playerWins !== null && params.oppWins !== null) {
    const teamAvgWins = (params.playerWins[0] + params.playerWins[1]) / 2;
    const oppAvgWins = (params.oppWins[0] + params.oppWins[1]) / 2;
    if (
      teamAvgWins - oppAvgWins >= ELO_STACKED_DUO_WINS_ADVANTAGE &&
      params.teamAvg >= params.oppAvg
    ) {
      hasWinsAdvantage = true;
    }
  }

  return hasEloAdvantage || hasWinsAdvantage;
}

function computeIndividualWinDelta(params: {
  baseDelta: number;
  players: [number, number];
  playerWins: [number, number] | null;
  oppWins: [number, number] | null;
  teamAvg: number;
  oppAvg: number;
  leaderMaxWins: number;
  isTournament: boolean;
  repeatIndex: number;
}): [number, number] {
  let factor = 1;
  if (
    isStackedStrongDuo({
      players: params.players,
      playerWins: params.playerWins,
      oppWins: params.oppWins,
      teamAvg: params.teamAvg,
      oppAvg: params.oppAvg,
      leaderMaxWins: params.leaderMaxWins,
    })
  ) {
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
  playerWins: [number, number] | null;
  oppWins: [number, number] | null;
  teamAvg: number;
  oppAvg: number;
  leaderMaxWins: number;
}): [number, number] {
  const stacked = isStackedStrongDuo({
    players: params.players,
    playerWins: params.playerWins,
    oppWins: params.oppWins,
    teamAvg: params.teamAvg,
    oppAvg: params.oppAvg,
    leaderMaxWins: params.leaderMaxWins,
  });

  const computeForOne = (
    selfElo: number,
    partnerElo: number,
    selfWins: number | null,
    partnerWins: number | null,
  ): number => {
    let factor = 1;
    const carryingBeginnerByWins =
      selfWins !== null &&
      partnerWins !== null &&
      selfWins >= ELO_STACKED_DUO_WINS_FLOOR &&
      partnerWins <= 1;

    if (stacked) {
      // Deux forts ensemble qui perdent contre moins forts : vraie sanction
      factor = ELO_STACKED_DUO_LOSS_FACTOR;
    } else if (
      selfElo - partnerElo >= ELO_MIXED_DUO_GAP ||
      carryingBeginnerByWins
    ) {
      // Un fort qui joue avec un joueur plus faible / debutant : bouclier anti-penalite
      factor = ELO_MIXED_DUO_CARRY_SHIELD;
    } else if (selfElo < INITIAL_ELO_RATING) {
      // Amorti debutant uniquement sous 1000 Elo
      factor = ELO_BEGINNER_LOSS_SOFTENING;
    }
    return -Math.max(1, Math.round(params.baseDelta * factor));
  };

  let w0: number | null = null;
  let w1: number | null = null;
  if (params.playerWins !== null) {
    w0 = params.playerWins[0];
    w1 = params.playerWins[1];
  }

  return [
    computeForOne(params.players[0], params.players[1], w0, w1),
    computeForOne(params.players[1], params.players[0], w1, w0),
  ];
}

// Elo 2v2 equilibre coinche calibre sur les victoires reelles des premiers :
// - Variance maitrisee (/550, 12%-88%), somme nulle sur matchs equilibres
// - Fort + nul (ecart >= 75 Elo ou >= 3V avec partenaire <= 1V) : bouclier perte x0.72
// - Deux forts ensemble (calibres sur les victoires du leader) vs moins forts : gain x0.70, perte x1.30
// - Debutant < 1000 : perte adoucie x0.75
export function computeEloMatchDeltas(params: {
  teamAElo: number;
  teamBElo: number;
  teamAPlayers?: [number, number];
  teamBPlayers?: [number, number];
  teamAPlayerWins?: [number, number];
  teamBPlayerWins?: [number, number];
  leaderMaxWins?: number;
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

  const kFactor = computeMatchKFactor({
    maxScore,
    isTournament: params.isTournament,
    isFinal: params.isFinal,
  });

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
  const winsA = params.teamAPlayerWins ?? null;
  const winsB = params.teamBPlayerWins ?? null;
  const leaderMaxWins = params.leaderMaxWins ?? 0;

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
      playerWins: winsA,
      oppWins: winsB,
      teamAvg: params.teamAElo,
      oppAvg: params.teamBElo,
      leaderMaxWins,
      isTournament: params.isTournament,
      repeatIndex,
    });
    const playerDeltasB = computeIndividualLossDeltas({
      baseDelta,
      players: playersB,
      playerWins: winsB,
      oppWins: winsA,
      teamAvg: params.teamBElo,
      oppAvg: params.teamAElo,
      leaderMaxWins,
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
    playerWins: winsB,
    oppWins: winsA,
    teamAvg: params.teamBElo,
    oppAvg: params.teamAElo,
    leaderMaxWins,
    isTournament: params.isTournament,
    repeatIndex,
  });
  const playerDeltasA = computeIndividualLossDeltas({
    baseDelta,
    players: playersA,
    playerWins: winsA,
    oppWins: winsB,
    teamAvg: params.teamAElo,
    oppAvg: params.teamBElo,
    leaderMaxWins,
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
