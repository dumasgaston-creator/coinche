export interface AnnualRankSnapshotEntry {
  playerId: string;
  displayName: string;
  rank: number;
  points: number;
}

export interface RecapAnnualEntry {
  playerId: string;
  displayName: string;
  rankBefore: number;
  rankAfter: number;
  rankDelta: number;
  pointsBefore: number;
  pointsAfter: number;
  pointsGained: number;
  isChampionTonight: boolean;
}

export interface RecapChampionInfo {
  teamId: string;
  teamName: string;
  player1Name: string;
  player2Name: string;
  playersLabel: string;
  winnerPhotoUrl: string;
  winnerPhotoCaption: string;
}

export interface RecapFinalistDuel {
  teamAName: string;
  teamAPlayers: string;
  scoreA: number;
  teamBName: string;
  teamBPlayers: string;
  scoreB: number;
  winnerSide: "a" | "b";
  targetScore: number;
}

export interface RecapChampionStep {
  id: string;
  phaseLabel: string;
  targetLabel: string;
  opponentPlayers: string;
  scoreFor: number;
  scoreAgainst: number;
}

export interface RecapCompactMatch {
  id: string;
  teamA: string;
  teamB: string;
  scoreA: number;
  scoreB: number;
  winnerSide: "a" | "b" | null;
}

export interface RecapCompactRound {
  phase: string;
  label: string;
  targetLabel: string;
  matches: RecapCompactMatch[];
}

export interface RecapPersonalJourney {
  teamCode: string;
  teamName: string;
  playersLabel: string;
  eveningRankLabel: string;
  eveningPoints: number;
  matchesWon: number;
  matchesPlayed: number;
  annualRankAfter: number;
  annualRankDelta: number;
}

export interface EveningRecapPayload {
  tournamentId: string;
  tournamentTitle: string;
  schoolYear: string;
  dateLabel: string;
  computedAt: string;
  isDemoData: boolean;
  champion: RecapChampionInfo;
  finalDuel: RecapFinalistDuel;
  championPath: RecapChampionStep[];
  compactBracket: RecapCompactRound[];
  annualTop10: RecapAnnualEntry[];
  personalJourney: RecapPersonalJourney | null;
}

export interface TournamentFinishedSignal {
  type: "coincheirb:tournament-finished";
  tournamentId: string;
  sentAt: string;
}
