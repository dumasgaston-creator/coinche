export const INITIAL_ELO_RATING = 1000;
export const ELO_COINCHE_SCALE = 550;
export const ELO_BEGINNER_LOSS_SOFTENING = 0.75;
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

export type TournamentMatchPhase =
  | "pool"
  | "round_of_16"
  | "quarterfinals"
  | "semifinals"
  | "final";

export type TournamentFinalStage =
  | "pool_eliminated"
  | "round_of_16"
  | "quarterfinals"
  | "semifinals"
  | "finalist"
  | "winner";

// Bareme fixe non cumulatif (seul le stade final atteint compte)
export const ELO_TOURNAMENT_STAGE_DELTAS: Readonly<
  Record<TournamentFinalStage, number>
> = {
  pool_eliminated: -25,
  round_of_16: 25,
  quarterfinals: 40,
  semifinals: 75,
  finalist: 105,
  winner: 145,
};

export const ELO_TOURNAMENT_STAGE_LABELS: Readonly<
  Record<TournamentFinalStage, string>
> = {
  pool_eliminated: "Éliminé en poules",
  round_of_16: "8es de finale",
  quarterfinals: "Quarts de finale",
  semifinals: "Demi-finales",
  finalist: "Finaliste (2e)",
  winner: "Vainqueur (1er)",
};

export const ELO_TOURNAMENT_PHASE_WIN_K: Readonly<
  Record<TournamentMatchPhase, number>
> = {
  pool: 0,
  round_of_16: 0,
  quarterfinals: 0,
  semifinals: 0,
  final: 0,
};
export const ELO_TOURNAMENT_LOSS_FACTOR = 0;

export function getTournamentStageEloDelta(stage: TournamentFinalStage): number {
  return ELO_TOURNAMENT_STAGE_DELTAS[stage];
}

// Attribue un seul palier final non cumulatif par equipe (vide si poules en cours)
export function resolveTournamentTeamStages(params: {
  teams: ReadonlyArray<{ id: string }>;
  matches: ReadonlyArray<{
    phase: TournamentMatchPhase;
    status: string;
    teamAId: string | null;
    teamBId: string | null;
    winnerTeamId: string | null;
  }>;
  tournamentStatus?: string;
}): Map<string, TournamentFinalStage> {
  const result = new Map<string, TournamentFinalStage>();
  let hasAssignedKnockoutMatch = false;
  for (const m of params.matches) {
    if (
      m.phase !== "pool" &&
      m.status !== "bye" &&
      (m.teamAId !== null || m.teamBId !== null)
    ) {
      hasAssignedKnockoutMatch = true;
      break;
    }
  }

  if (!hasAssignedKnockoutMatch && params.tournamentStatus !== "completed") {
    return result;
  }

  const finalTeams = new Set<string>();
  const semiTeams = new Set<string>();
  const qfTeams = new Set<string>();
  const r16Teams = new Set<string>();
  const playedAnyMatch = new Set<string>();
  let finalWinnerId: string | null = null;

  for (const m of params.matches) {
    if (m.status === "completed" || m.status === "forfeit") {
      if (m.teamAId !== null) {
        playedAnyMatch.add(m.teamAId);
      }
      if (m.teamBId !== null) {
        playedAnyMatch.add(m.teamBId);
      }
    }

    if (m.phase === "pool" || m.status === "bye") {
      continue;
    }

    let bucket: Set<string> | null = null;
    if (m.phase === "final") {
      bucket = finalTeams;
      if (
        (m.status === "completed" || m.status === "forfeit") &&
        m.winnerTeamId !== null
      ) {
        finalWinnerId = m.winnerTeamId;
      }
    } else if (m.phase === "semifinals") {
      bucket = semiTeams;
    } else if (m.phase === "quarterfinals") {
      bucket = qfTeams;
    } else if (m.phase === "round_of_16") {
      bucket = r16Teams;
    }

    if (bucket !== null) {
      if (m.teamAId !== null) {
        bucket.add(m.teamAId);
      }
      if (m.teamBId !== null) {
        bucket.add(m.teamBId);
      }
    }
  }

  for (const team of params.teams) {
    if (finalWinnerId !== null && finalWinnerId === team.id) {
      result.set(team.id, "winner");
    } else if (finalTeams.has(team.id)) {
      result.set(team.id, "finalist");
    } else if (semiTeams.has(team.id)) {
      result.set(team.id, "semifinals");
    } else if (qfTeams.has(team.id)) {
      result.set(team.id, "quarterfinals");
    } else if (r16Teams.has(team.id)) {
      result.set(team.id, "round_of_16");
    } else if (playedAnyMatch.has(team.id)) {
      result.set(team.id, "pool_eliminated");
    }
  }

  return result;
}

// Calcule K : 0 par match en tournoi (palier final fixe), courbe racine carree plafonnee au BAR
export function computeMatchKFactor(params: {
  maxScore: number;
  isTournament: boolean;
  isFinal: boolean;
  tournamentPhase?: TournamentMatchPhase | null;
}): number {
  if (params.isTournament) {
    return 0;
  }
  if (params.maxScore < 500) {
    return 0;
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
  isTournament: boolean;
}): [number, number] {
  if (params.isTournament) {
    // bouclier tournoi : 0 perte pr les perdants
    if (ELO_TOURNAMENT_LOSS_FACTOR <= 0) {
      return [0, 0];
    }
    const tourneyLoss = -Math.max(
      1,
      Math.round(params.baseDelta * ELO_TOURNAMENT_LOSS_FACTOR),
    );
    return [tourneyLoss, tourneyLoss];
  }

  const stacked = isStackedStrongDuo({
    players: params.players,
    playerWins: params.playerWins,
    oppWins: params.oppWins,
    teamAvg: params.teamAvg,
    oppAvg: params.oppAvg,
    leaderMaxWins: params.leaderMaxWins,
  });

  // Les 2 coequipiers perdent tjs exactement le meme Elo (zero avantage individuel)
  let factor = 1;
  const bothBeginners =
    params.players[0] < INITIAL_ELO_RATING &&
    params.players[1] < INITIAL_ELO_RATING;

  if (stacked) {
    // Deux forts ensemble qui perdent contre moins forts : vraie sanction
    factor = ELO_STACKED_DUO_LOSS_FACTOR;
  } else if (bothBeginners) {
    // Amorti debutant uniquement si les 2 partenaires sont sous 1000 Elo
    factor = ELO_BEGINNER_LOSS_SOFTENING;
  }

  const loss = -Math.max(1, Math.round(params.baseDelta * factor));
  return [loss, loss];
}

// Elo 2v2 equilibre coinche calibre sur les victoires reelles des premiers :
// - Symetrie stricte par equipe : les 2 coequipiers gagnent ou perdent tjs le meme Elo
// - Variance maitrisee (/550, 12%-88%), somme nulle sur matchs equilibres
// - Deux forts ensemble (calibres sur les victoires du leader) vs moins forts : gain x0.70, perte x1.30
// - Duo de debutants (< 1000 tous les 2) : perte adoucie x0.75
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
  tournamentPhase?: TournamentMatchPhase | null;
  sameQuartetGameNumber?: number;
}): {
  countsWinLoss: boolean;
  deltaA: number;
  deltaB: number;
  playerDeltasA: [number, number];
  playerDeltasB: [number, number];
} {
  const maxScore = Math.max(params.scoreA, params.scoreB);
  const kFactor = computeMatchKFactor({
    maxScore,
    isTournament: params.isTournament,
    isFinal: params.isFinal,
    tournamentPhase: params.tournamentPhase,
  });
  const countsWinLoss = kFactor > 0 && (params.isTournament || maxScore >= 500);
  if (!countsWinLoss) {
    return {
      countsWinLoss: false,
      deltaA: 0,
      deltaB: 0,
      playerDeltasA: [0, 0],
      playerDeltasB: [0, 0],
    };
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
      isTournament: params.isTournament,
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
    isTournament: params.isTournament,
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
