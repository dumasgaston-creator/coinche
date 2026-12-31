import {
  normalizeComparisonKey,
  sanitizePlainName,
} from "@/lib/security/sanitize";
import {
  findUnifiedTeam,
  formatOptionalTeamNickname,
  formatPlayersPrimaryName,
  type UnifiedMatchRecord,
  type UnifiedTournamentState,
} from "@/lib/tournament/live-store-types";
import { isUploadedNonRankedExcelTournament } from "@/lib/tournament/excel-test-tournament";
import { isNetworkSyncDisabled } from "@/lib/offline/offline-mode";
import {
  ELO_TOURNAMENT_PHASE_WIN_K,
  ELO_TOURNAMENT_STAGE_DELTAS,
  ELO_TOURNAMENT_STAGE_LABELS,
  INITIAL_ELO_RATING,
  computeEloMatchDeltas,
  computeExpectedEloScore,
  computeMatchKFactor,
  getEloMarginTier,
  resolveTournamentTeamStages,
  type TournamentFinalStage,
  type TournamentMatchPhase,
} from "@/lib/casual/elo-engine";
import { resolveCanonicalPlayerName } from "@/lib/casual/player-aliases";

export {
  ELO_TOURNAMENT_PHASE_WIN_K,
  ELO_TOURNAMENT_STAGE_DELTAS,
  ELO_TOURNAMENT_STAGE_LABELS,
  INITIAL_ELO_RATING,
  computeEloMatchDeltas,
  computeMatchKFactor,
  getEloMarginTier,
  resolveTournamentTeamStages,
  type TournamentFinalStage,
  type TournamentMatchPhase,
};

export const CASUAL_STORE_KEY = "coincheirb-casual-games-v2";
export const PLAYER_DIRECTORY_STORE_KEY = "coincheirb-player-directory-v1";
export const CASUAL_BROADCAST_CHANNEL = "coincheirb-casual-sync";
export const CASUAL_LOCAL_EVENT = "coincheirb-casual-updated";
export const PLACEMENT_MIN_GAMES = 3;
export const DUO_PLACEMENT_MIN_GAMES = 2;

export type CasualSpecialTag =
  | "capot"
  | "generale"
  | "coinche"
  | "surcoinche"
  | "parlante"
  | "belote"
  | null;

export type EnseirbDepartment =
  | "Informatique"
  | "Électronique"
  | "Télécoms"
  | "Matmeca"
  | "RSI"
  | "ENSEIRB";

export type EnseirbPromoYear = "1A" | "2A" | "3A" | "Alumni";

export interface SchoolPlayerDirectoryEntry {
  id: string;
  name: string;
  normalizedKey: string;
  department: EnseirbDepartment;
  promoYear: EnseirbPromoYear;
  playStyle: string;
  favoriteAnnouncement: string;
  addedByPseudo: string | null;
  createdAt: string;
}

export interface CasualDealRecord {
  id: string;
  dealNumber: number;
  pointsTeamA: number;
  pointsTeamB: number;
  specialTag: CasualSpecialTag;
}

export interface CasualGameRecord {
  id: string;
  createdAt: string;
  completedAt: string | null;
  locationLabel: string;
  targetScore: number | null;
  teamA: [string, string];
  teamB: [string, string];
  scoreA: number;
  scoreB: number;
  deals: CasualDealRecord[];
  status: "in_progress" | "completed";
  winnerSide: "team_a" | "team_b" | null;
  createdByPseudo?: string | null;
  disputeStatus?: "open" | "resolved" | null;
  disputeBy?: string | null;
  disputeReason?: string | null;
  disputeAt?: string | null;
  disputeDealNumber?: number | null;
  disputeTarget?: string | null;
  adminEditedAt?: string | null;
  revision?: number;
  updatedAt?: string | null;
  localOnly?: boolean;
}

// Revision monotone pour departager ajout vs annulation de donne
export function getEffectiveCasualGameRevision(game: CasualGameRecord): number {
  if (
    typeof game.revision === "number" &&
    Number.isFinite(game.revision) &&
    game.revision >= 0
  ) {
    return Math.floor(game.revision);
  }
  let fallback = game.deals.length;
  if (game.status === "completed") {
    fallback += 1;
  }
  return fallback;
}

export function bumpCasualGameRevision(game: CasualGameRecord): number {
  return getEffectiveCasualGameRevision(game) + 1;
}

// Fusionne une partie locale et sa copie serveur sans jamais ressusciter une donne annulee
export function mergeRemoteCasualGameWithLocal(
  localGame: CasualGameRecord,
  remoteGame: CasualGameRecord,
): { chosen: CasualGameRecord; shouldPushLocal: boolean } {
  if (localGame.localOnly === true) {
    return { chosen: localGame, shouldPushLocal: false };
  }

  const localAdminEdit = localGame.adminEditedAt ?? "";
  const remoteAdminEdit = remoteGame.adminEditedAt ?? "";
  if (localAdminEdit.length > 0 && localAdminEdit > remoteAdminEdit) {
    return { chosen: localGame, shouldPushLocal: false };
  }
  if (remoteAdminEdit.length > 0 && remoteAdminEdit > localAdminEdit) {
    return { chosen: remoteGame, shouldPushLocal: false };
  }

  if (
    remoteGame.disputeStatus === "resolved" &&
    localGame.disputeStatus === "open"
  ) {
    return { chosen: remoteGame, shouldPushLocal: false };
  }

  const localRev = getEffectiveCasualGameRevision(localGame);
  const remoteRev = getEffectiveCasualGameRevision(remoteGame);

  if (localRev > remoteRev) {
    // Si un autre joueur a ouvert un signalement entre-temps, on garde notre revision locale + le signalement
    if (
      remoteGame.disputeStatus === "open" &&
      localGame.disputeStatus !== "open"
    ) {
      return {
        chosen: {
          ...localGame,
          disputeStatus: remoteGame.disputeStatus,
          disputeBy: remoteGame.disputeBy,
          disputeReason: remoteGame.disputeReason,
          disputeAt: remoteGame.disputeAt,
          disputeDealNumber: remoteGame.disputeDealNumber,
          disputeTarget: remoteGame.disputeTarget,
        },
        shouldPushLocal: true,
      };
    }
    return { chosen: localGame, shouldPushLocal: true };
  }

  if (remoteRev > localRev) {
    return { chosen: remoteGame, shouldPushLocal: false };
  }

  // Meme revision : on departage par horodatage updatedAt, sinon serveur
  const localUpdatedAt = localGame.updatedAt ?? "";
  const remoteUpdatedAt = remoteGame.updatedAt ?? "";
  if (
    localUpdatedAt.length > 0 &&
    remoteUpdatedAt.length > 0 &&
    localUpdatedAt > remoteUpdatedAt
  ) {
    return { chosen: localGame, shouldPushLocal: true };
  }

  if (
    remoteGame.disputeStatus === "open" &&
    localGame.disputeStatus !== "open"
  ) {
    return { chosen: remoteGame, shouldPushLocal: false };
  }

  // Legacy sans revision explicite : evite d'ecraser une donne en cours de saisie
  const bothLegacy =
    localGame.revision === undefined && remoteGame.revision === undefined;
  if (bothLegacy) {
    const localDone = localGame.status === "completed";
    const remoteDone = remoteGame.status === "completed";
    if (
      localGame.deals.length > remoteGame.deals.length ||
      (localDone && !remoteDone)
    ) {
      return { chosen: localGame, shouldPushLocal: true };
    }
  }

  return { chosen: remoteGame, shouldPushLocal: false };
}

export interface PlayerMatchHistoryDeal {
  id: string;
  dealNumber: number;
  pointsTeamA: number;
  pointsTeamB: number;
  specialTag: string | null;
}

export interface PlayerMatchHistoryEntry {
  matchId: string;
  casualGameId: string | null;
  source: "casual" | "tournament";
  dateIso: string;
  locationLabel: string;
  teamA: [string, string];
  teamB: [string, string];
  playerSide: "team_a" | "team_b";
  scoreA: number;
  scoreB: number;
  won: boolean;
  countsElo: boolean;
  eloBefore: number;
  eloDelta: number;
  eloAfter: number;
  status: "in_progress" | "completed" | "forfeit";
  tournamentStageLabel?: string | null;
  deals: PlayerMatchHistoryDeal[];
  disputeStatus: "open" | "resolved" | null;
  disputeBy: string | null;
  disputeReason: string | null;
  disputeDealNumber: number | null;
}

export interface DuoMatchHistoryEntry {
  matchId: string;
  casualGameId: string | null;
  source: "casual" | "tournament";
  dateIso: string;
  locationLabel: string;
  teamA: [string, string];
  teamB: [string, string];
  duoSide: "team_a" | "team_b";
  scoreA: number;
  scoreB: number;
  won: boolean;
  countsElo: boolean;
  duoEloBefore: number;
  duoEloDelta: number;
  duoEloAfter: number;
  status: "in_progress" | "completed" | "forfeit";
  tournamentStageLabel?: string | null;
  deals: PlayerMatchHistoryDeal[];
  disputeStatus: "open" | "resolved" | null;
  disputeBy: string | null;
  disputeReason: string | null;
  disputeDealNumber: number | null;
}

export interface PlayerAnnualStandingLive {
  rank: number;
  isPlaced: boolean;
  playerKey: string;
  displayName: string;
  department: EnseirbDepartment;
  promoYear: EnseirbPromoYear;
  playStyle: string;
  addedByPseudo: string | null;
  annualPoints: number;
  netBalance: number;
  gamesPlayed: number;
  gamesWon: number;
  gamesLost: number;
  winRatePercent: number;
  currentStreak: number;
  casualGames: number;
  tournamentGames: number;
  pointsScored: number;
  pointsConceded: number;
  capotsCount: number;
  generalesCount: number;
  coinchesCount: number;
  tournamentPoints: number;
  casualWinPoints: number;
  casualLossPenaltyPoints: number;
  bestPartner: { name: string; wins: number; games: number } | null;
  nemesis: { name: string; losses: number; games: number } | null;
  favoriteVictim: { name: string; wins: number; games: number } | null;
}

export interface TeamAnnualStandingLive {
  rank: number;
  isPlaced: boolean;
  teamKey: string;
  player1Name: string;
  player2Name: string;
  pairLabel: string;
  teamNickname: string | null;
  promotionLabel: string;
  teamPoints: number;
  matchesPlayed: number;
  matchesWon: number;
  matchesLost: number;
  winRatePercent: number;
  tournamentMatchesPlayed: number;
  tournamentMatchesWon: number;
  casualMatchesPlayed: number;
  casualMatchesWon: number;
  tournamentsFinalWon: number;
  pointsScored: number;
  pointsConceded: number;
  netBalance: number;
  capotsCount: number;
  generalesCount: number;
  coinchesCount: number;
  currentWinStreak: number;
  bestWinStreak: number;
}

export interface PartnerCompatibilityProfile {
  playerKey: string;
  displayName: string;
  isKnownInDirectory: boolean;
  department: EnseirbDepartment;
  promoYear: EnseirbPromoYear;
  playStyle: string;
  favoriteAnnouncement: string;
  addedByPseudo: string | null;
  overallGames: number;
  overallWins: number;
  overallLosses: number;
  overallWinRatePercent: number;
  overallNetBalance: number;
  overallCapots: number;
  overallGenerales: number;
  gamesTogether: number;
  winsTogether: number;
  lossesTogether: number;
  winRateTogetherPercent: number;
  netPointsTogether: number;
  capotsTogether: number;
  generalesTogether: number;
  chemistryLabel: string;
  chemistryTone: "pass" | "amber" | "terracotta" | "neutral";
  gamesAgainst: number;
  myWinsAgainst: number;
  myLossesAgainst: number;
}

/**
 * Demarre a zero partie fictive : le classement se construit exclusivement
 * avec les vrais joueurs et binomes de l'ENSEIRB.
 */
export function createDefaultCasualGames(): CasualGameRecord[] {
  return [];
}

function notifyCasualListeners(count: number): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.dispatchEvent(new CustomEvent(CASUAL_LOCAL_EVENT));
  } catch {
    // Ignore
  }
  if ("BroadcastChannel" in window) {
    try {
      const ch = new BroadcastChannel(CASUAL_BROADCAST_CHANNEL);
      ch.postMessage({ kind: "casual_sync", count });
      ch.close();
    } catch {
      // Ignore
    }
  }
}

export function readCasualGames(): CasualGameRecord[] {
  if (typeof window === "undefined") {
    return createDefaultCasualGames();
  }
  try {
    // Purge de l'ancienne cle contenant des parties fictives
    window.localStorage.removeItem("coincheirb-casual-games-v1");
    const raw = window.localStorage.getItem(CASUAL_STORE_KEY);
    if (raw !== null && raw.length > 0) {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed as CasualGameRecord[];
      }
    }
  } catch {
    // Ignore
  }
  const defaults = createDefaultCasualGames();
  writeCasualGames(defaults);
  return defaults;
}

export function writeCasualGames(games: CasualGameRecord[]): CasualGameRecord[] {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(CASUAL_STORE_KEY, JSON.stringify(games));
    } catch {
      // Ignore
    }
    notifyCasualListeners(games.length);
  }
  return games;
}

export function readPlayerDirectory(): SchoolPlayerDirectoryEntry[] {
  if (typeof window === "undefined") {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(PLAYER_DIRECTORY_STORE_KEY);
    if (raw !== null && raw.length > 0) {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed as SchoolPlayerDirectoryEntry[];
      }
    }
  } catch {
    // Ignore
  }
  return [];
}

export function writePlayerDirectory(
  entries: SchoolPlayerDirectoryEntry[],
): SchoolPlayerDirectoryEntry[] {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(
        PLAYER_DIRECTORY_STORE_KEY,
        JSON.stringify(entries),
      );
    } catch {
      // Ignore
    }
    notifyCasualListeners(entries.length);
  }
  return entries;
}

/**
 * Permet a un joueur connecte d'ajouter ou d'enrichir la fiche d'un partenaire / joueur de l'ENSEIRB
 * meme s'il n'est pas cette personne, afin de le connaitre, le selectionner et construire le classement.
 */
export function registerOrUpdateDirectoryPlayer(params: {
  name: string;
  department?: EnseirbDepartment;
  promoYear?: EnseirbPromoYear;
  playStyle?: string;
  favoriteAnnouncement?: string;
  addedByPseudo: string | null;
}): SchoolPlayerDirectoryEntry {
  const cleanName = sanitizePlainName(params.name);
  const normKey = normalizeComparisonKey(cleanName);
  if (normKey.length < 2) {
    throw new Error("Le prénom ou pseudo du joueur doit contenir au moins 2 caractères.");
  }

  let dept: EnseirbDepartment = "ENSEIRB";
  if (params.department !== undefined) {
    dept = params.department;
  }

  let promo: EnseirbPromoYear = "2A";
  if (params.promoYear !== undefined) {
    promo = params.promoYear;
  }

  let style = "Régulier au BAR";
  if (params.playStyle !== undefined && params.playStyle.trim().length > 0) {
    style = sanitizePlainName(params.playStyle).slice(0, 48);
  }

  let fav = "Coinche ×2";
  if (
    params.favoriteAnnouncement !== undefined &&
    params.favoriteAnnouncement.trim().length > 0
  ) {
    fav = sanitizePlainName(params.favoriteAnnouncement).slice(0, 36);
  }

  let addedBy: string | null = null;
  if (params.addedByPseudo !== null && params.addedByPseudo.trim().length > 0) {
    addedBy = sanitizePlainName(params.addedByPseudo).slice(0, 40);
  }

  const current = readPlayerDirectory();
  const existingIdx = current.findIndex((p) => p.normalizedKey === normKey);

  if (existingIdx >= 0) {
    const existing = current[existingIdx];
    if (existing !== undefined) {
      const updatedEntry: SchoolPlayerDirectoryEntry = {
        ...existing,
        name: cleanName,
        department: dept,
        promoYear: promo,
        playStyle: style,
        favoriteAnnouncement: fav,
        addedByPseudo: addedBy ?? existing.addedByPseudo,
      };
      const nextList = [...current];
      nextList[existingIdx] = updatedEntry;
      writePlayerDirectory(nextList);
      if (typeof window !== "undefined" && !isNetworkSyncDisabled()) {
        void fetch("/api/casual/sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "upsert_player", player: updatedEntry }),
        }).catch(() => {});
      }
      return updatedEntry;
    }
  }

  const created: SchoolPlayerDirectoryEntry = {
    id: `dir-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    name: cleanName,
    normalizedKey: normKey,
    department: dept,
    promoYear: promo,
    playStyle: style,
    favoriteAnnouncement: fav,
    addedByPseudo: addedBy,
    createdAt: new Date().toISOString(),
  };

  writePlayerDirectory([created, ...current]);
  if (typeof window !== "undefined" && !isNetworkSyncDisabled()) {
    void fetch("/api/casual/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "upsert_player", player: created }),
    }).catch(() => {});
  }
  return created;
}

export function removeDirectoryPlayer(playerId: string): SchoolPlayerDirectoryEntry[] {
  const current = readPlayerDirectory();
  return writePlayerDirectory(current.filter((p) => p.id !== playerId));
}

export function startCasualGame(params: {
  playerA1: string;
  playerA2: string;
  playerB1: string;
  playerB2: string;
  targetScore: number | null;
  locationLabel?: string;
  createdByPseudo?: string | null;
  localOnly?: boolean;
}): CasualGameRecord {
  const pA1 = sanitizePlainName(params.playerA1);
  const pA2 = sanitizePlainName(params.playerA2);
  const pB1 = sanitizePlainName(params.playerB1);
  const pB2 = sanitizePlainName(params.playerB2);

  if (pA1.length < 1 || pA2.length < 1 || pB1.length < 1 || pB2.length < 1) {
    throw new Error("Renseignez les 4 joueurs (prénom ou pseudo).");
  }

  const keys = [
    normalizeComparisonKey(pA1),
    normalizeComparisonKey(pA2),
    normalizeComparisonKey(pB1),
    normalizeComparisonKey(pB2),
  ];
  const uniqueKeys = new Set(keys);
  if (uniqueKeys.size < 4) {
    throw new Error("Les 4 joueurs autour de la table doivent être distincts.");
  }

  let creator = pA1;
  if (
    params.createdByPseudo !== undefined &&
    params.createdByPseudo !== null &&
    params.createdByPseudo.trim().length > 0
  ) {
    creator = sanitizePlainName(params.createdByPseudo);
  }

  const nowIso = new Date().toISOString();
  const isLocalOnly = params.localOnly === true || isNetworkSyncDisabled();

  const game: CasualGameRecord = {
    id: `casual-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    createdAt: nowIso,
    completedAt: null,
    locationLabel: params.locationLabel ?? "Au BAR",
    targetScore: params.targetScore,
    teamA: [pA1, pA2],
    teamB: [pB1, pB2],
    scoreA: 0,
    scoreB: 0,
    deals: [],
    status: "in_progress",
    winnerSide: null,
    createdByPseudo: creator,
    disputeStatus: null,
    disputeBy: null,
    disputeReason: null,
    disputeAt: null,
    revision: 1,
    updatedAt: nowIso,
    localOnly: isLocalOnly,
  };

  const current = readCasualGames();
  writeCasualGames([game, ...current]);
  pushCasualGameToServer(game);
  return game;
}

// Lance un compteur 100% local sans reseau ni saisie des 4 comptes
export function startQuickLocalCounterGame(params?: {
  teamALabel?: string;
  teamBLabel?: string;
  targetScore?: number | null;
}): CasualGameRecord {
  let labelA = "Nous";
  let labelB = "Eux";
  if (
    params?.teamALabel !== undefined &&
    sanitizePlainName(params.teamALabel).length > 0
  ) {
    labelA = sanitizePlainName(params.teamALabel).slice(0, 24);
  }
  if (
    params?.teamBLabel !== undefined &&
    sanitizePlainName(params.teamBLabel).length > 0
  ) {
    labelB = sanitizePlainName(params.teamBLabel).slice(0, 24);
  }

  let target: number | null = 1000;
  if (params !== undefined && params.targetScore !== undefined) {
    target = params.targetScore;
  }

  const nowIso = new Date().toISOString();
  const game: CasualGameRecord = {
    id: `local-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    createdAt: nowIso,
    completedAt: null,
    locationLabel: "Compteur local (hors-ligne)",
    targetScore: target,
    teamA: [labelA, "J2"],
    teamB: [labelB, "J4"],
    scoreA: 0,
    scoreB: 0,
    deals: [],
    status: "in_progress",
    winnerSide: null,
    createdByPseudo: "Local",
    disputeStatus: null,
    disputeBy: null,
    disputeReason: null,
    disputeAt: null,
    revision: 1,
    updatedAt: nowIso,
    localOnly: true,
  };

  const current = readCasualGames();
  writeCasualGames([game, ...current]);
  return game;
}

export function reportCasualGameDisputeInStore(params: {
  gameId: string;
  reportedBy: string;
  reason: string;
  dealNumber?: number | null;
  targetLabel?: string | null;
}): CasualGameRecord[] {
  const cleanReporter = sanitizePlainName(params.reportedBy) || "Joueur";
  const cleanReason =
    sanitizePlainName(params.reason).slice(0, 240) ||
    "Contestation de score / perte de points injustifiée";
  let cleanDealNum: number | null = null;
  if (
    params.dealNumber !== undefined &&
    params.dealNumber !== null &&
    Number.isInteger(params.dealNumber) &&
    params.dealNumber > 0
  ) {
    cleanDealNum = params.dealNumber;
  }
  let cleanTarget: string | null = null;
  if (
    params.targetLabel !== undefined &&
    params.targetLabel !== null &&
    params.targetLabel.trim().length > 0
  ) {
    cleanTarget = sanitizePlainName(params.targetLabel).slice(0, 80);
  }
  const current = readCasualGames();
  let changedGame: CasualGameRecord | null = null;
  const updated = current.map((g) => {
    if (g.id !== params.gameId) {
      return g;
    }
    const nowIso = new Date().toISOString();
    const nextG: CasualGameRecord = {
      ...g,
      disputeStatus: "open",
      disputeBy: cleanReporter,
      disputeReason: cleanReason,
      disputeAt: nowIso,
      disputeDealNumber: cleanDealNum,
      disputeTarget: cleanTarget,
      revision: bumpCasualGameRevision(g),
      updatedAt: nowIso,
    };
    changedGame = nextG;
    return nextG;
  });
  const saved = writeCasualGames(updated);
  if (changedGame !== null) {
    pushCasualGameToServer(changedGame);
  }
  return saved;
}

export function applyDealToCasualGame(
  game: CasualGameRecord,
  pointsTeamA: number,
  pointsTeamB: number,
  specialTag: CasualSpecialTag,
): CasualGameRecord {
  const nextDealNum = game.deals.length + 1;
  const deal: CasualDealRecord = {
    id: `${game.id}-d${nextDealNum}-${Date.now()}`,
    dealNumber: nextDealNum,
    pointsTeamA,
    pointsTeamB,
    specialTag,
  };
  const nextDeals = [...game.deals, deal];
  let sumA = 0;
  let sumB = 0;
  for (const d of nextDeals) {
    sumA += d.pointsTeamA;
    sumB += d.pointsTeamB;
  }

  let status: "in_progress" | "completed" = "in_progress";
  let winnerSide: "team_a" | "team_b" | null = null;
  let completedAt: string | null = game.completedAt;

  const nowIso = new Date().toISOString();
  if (
    game.targetScore !== null &&
    (sumA >= game.targetScore || sumB >= game.targetScore) &&
    sumA !== sumB
  ) {
    status = "completed";
    completedAt = nowIso;
    if (sumA > sumB) {
      winnerSide = "team_a";
    } else {
      winnerSide = "team_b";
    }
  }

  return {
    ...game,
    deals: nextDeals,
    scoreA: sumA,
    scoreB: sumB,
    status,
    winnerSide,
    completedAt,
    revision: bumpCasualGameRevision(game),
    updatedAt: nowIso,
  };
}

// File d'envoi serie par partie -> evite qu'un POST lent d'ajout n'ecrase une annulation qui suit
const casualPushChains = new Map<string, Promise<void>>();
const pendingCasualPushPayload = new Map<string, CasualGameRecord>();

export function pushCasualGameToServer(game: CasualGameRecord): void {
  if (typeof window === "undefined") {
    return;
  }
  if (game.localOnly === true || isNetworkSyncDisabled()) {
    return;
  }

  pendingCasualPushPayload.set(game.id, game);

  if (casualPushChains.has(game.id)) {
    return;
  }

  const runFlush = async () => {
    try {
      while (pendingCasualPushPayload.has(game.id)) {
        const latest = pendingCasualPushPayload.get(game.id);
        pendingCasualPushPayload.delete(game.id);
        if (
          latest === undefined ||
          latest.localOnly === true ||
          isNetworkSyncDisabled()
        ) {
          break;
        }
        try {
          await fetch("/api/casual/sync", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "upsert_game", game: latest }),
          });
        } catch {
          // Ignore erreur reseau, la copie locale reste intacte
          break;
        }
      }
    } finally {
      casualPushChains.delete(game.id);
    }
  };

  casualPushChains.set(game.id, runFlush());
}

export function addDealToCasualGameInStore(params: {
  gameId: string;
  pointsTeamA: number;
  pointsTeamB: number;
  specialTag: CasualSpecialTag;
}): CasualGameRecord[] {
  const current = readCasualGames();
  let changedGame: CasualGameRecord | null = null;
  const updated = current.map((g) => {
    if (g.id !== params.gameId) {
      return g;
    }
    const nextG = applyDealToCasualGame(
      g,
      params.pointsTeamA,
      params.pointsTeamB,
      params.specialTag,
    );
    changedGame = nextG;
    return nextG;
  });
  const saved = writeCasualGames(updated);
  if (changedGame !== null) {
    pushCasualGameToServer(changedGame);
  }
  return saved;
}

export function undoLastDealInCasualGameStore(
  gameId: string,
): CasualGameRecord[] {
  const current = readCasualGames();
  let changedGame: CasualGameRecord | null = null;
  const updated = current.map((g) => {
    if (g.id !== gameId || g.deals.length === 0) {
      return g;
    }
    const nextDeals = g.deals.slice(0, g.deals.length - 1);
    let sumA = 0;
    let sumB = 0;
    for (const d of nextDeals) {
      sumA += d.pointsTeamA;
      sumB += d.pointsTeamB;
    }
    const nextG: CasualGameRecord = {
      ...g,
      deals: nextDeals,
      scoreA: sumA,
      scoreB: sumB,
      status: "in_progress" as const,
      winnerSide: null,
      completedAt: null,
      revision: bumpCasualGameRevision(g),
      updatedAt: new Date().toISOString(),
    };
    changedGame = nextG;
    return nextG;
  });
  const saved = writeCasualGames(updated);
  if (changedGame !== null) {
    pushCasualGameToServer(changedGame);
  }
  return saved;
}

export function finishCasualGameInStore(params: {
  gameId: string;
  scoreA?: number;
  scoreB?: number;
}): CasualGameRecord[] {
  const current = readCasualGames();
  let changedGame: CasualGameRecord | null = null;
  const updated = current.map((g) => {
    if (g.id !== params.gameId) {
      return g;
    }
    const finalA = params.scoreA ?? g.scoreA;
    const finalB = params.scoreB ?? g.scoreB;
    if (finalA === finalB) {
      return g;
    }
    let winnerSide: "team_a" | "team_b" = "team_a";
    if (finalB > finalA) {
      winnerSide = "team_b";
    }
    const nowIso = new Date().toISOString();
    const nextG: CasualGameRecord = {
      ...g,
      scoreA: finalA,
      scoreB: finalB,
      status: "completed" as const,
      winnerSide,
      completedAt: nowIso,
      revision: bumpCasualGameRevision(g),
      updatedAt: nowIso,
    };
    changedGame = nextG;
    return nextG;
  });
  const saved = writeCasualGames(updated);
  if (changedGame !== null) {
    pushCasualGameToServer(changedGame);
  }
  return saved;
}

/**
 * Permet de modifier l'objectif de score d'une partie pendant le jeu
 * (ex. passer de 1000 à 1500, 2000, une valeur personnalisée > 1000 ou Libre).
 * Si la partie venait d'être terminée et que le nouvel objectif dépasse les scores actuels
 * (ou devient Libre), elle repasse automatiquement en cours pour continuer à jouer.
 */
export function updateCasualGameTargetScoreInStore(params: {
  gameId: string;
  targetScore: number | null;
}): CasualGameRecord[] {
  let cleanTarget: number | null = null;
  if (params.targetScore !== null) {
    const rounded = Math.round(params.targetScore);
    if (!Number.isFinite(rounded) || rounded < 100 || rounded > 5000) {
      return readCasualGames();
    }
    cleanTarget = rounded;
  }

  const current = readCasualGames();
  let changedGame: CasualGameRecord | null = null;
  const updated = current.map((g) => {
    if (g.id !== params.gameId) {
      return g;
    }
    let nextStatus: "in_progress" | "completed" = g.status;
    let nextWinnerSide: "team_a" | "team_b" | null = g.winnerSide;
    let nextCompletedAt: string | null = g.completedAt;

    if (g.status === "completed") {
      if (
        cleanTarget === null ||
        (g.scoreA < cleanTarget && g.scoreB < cleanTarget)
      ) {
        nextStatus = "in_progress";
        nextWinnerSide = null;
        nextCompletedAt = null;
      }
    }

    const nextG: CasualGameRecord = {
      ...g,
      targetScore: cleanTarget,
      status: nextStatus,
      winnerSide: nextWinnerSide,
      completedAt: nextCompletedAt,
      revision: bumpCasualGameRevision(g),
      updatedAt: new Date().toISOString(),
    };
    changedGame = nextG;
    return nextG;
  });
  const saved = writeCasualGames(updated);
  if (changedGame !== null) {
    pushCasualGameToServer(changedGame);
  }
  return saved;
}

export async function claimGuestProfileForConnectedAccount(params: {
  guestName: string;
  targetPseudo: string;
}): Promise<{ ok: boolean; message: string }> {
  const cleanGuest = sanitizePlainName(params.guestName);
  const guestKey = normalizeComparisonKey(cleanGuest);
  const cleanTarget = sanitizePlainName(params.targetPseudo);
  const targetKey = normalizeComparisonKey(cleanTarget);

  if (guestKey.length < 2 || targetKey.length < 2 || guestKey === targetKey) {
    return {
      ok: false,
      message: "Nom invité invalide ou déjà rattaché à ton compte.",
    };
  }

  try {
    const res = await fetch("/api/casual/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "claim_guest_name",
        guestName: cleanGuest,
      }),
    });
    const json = (await res.json().catch(() => null)) as {
      ok?: boolean;
      message?: string;
      error?: string;
    } | null;

    if (!res.ok) {
      return {
        ok: false,
        message:
          json?.error ?? "Impossible de rallier ce profil sans compte.",
      };
    }

    // Met aussi a jour immediatement le localStorage local
    const localGames = readCasualGames().map((game) => {
      const replaceIfGuest = (name: string): string => {
        if (normalizeComparisonKey(name) === guestKey) {
          return cleanTarget;
        }
        return name;
      };
      const nextA0 = replaceIfGuest(game.teamA[0]);
      const nextA1 = replaceIfGuest(game.teamA[1]);
      const nextB0 = replaceIfGuest(game.teamB[0]);
      const nextB1 = replaceIfGuest(game.teamB[1]);
      const uniq = new Set([
        normalizeComparisonKey(nextA0),
        normalizeComparisonKey(nextA1),
        normalizeComparisonKey(nextB0),
        normalizeComparisonKey(nextB1),
      ]);
      if (uniq.size === 4) {
        return {
          ...game,
          teamA: [nextA0, nextA1] as [string, string],
          teamB: [nextB0, nextB1] as [string, string],
        };
      }
      return game;
    });
    writeCasualGames(localGames);

    const localDir = readPlayerDirectory().filter(
      (d) => d.normalizedKey !== guestKey,
    );
    writePlayerDirectory(localDir);

    return {
      ok: true,
      message:
        json?.message ??
        `Profil « ${cleanGuest} » rallié à ton compte @${cleanTarget} !`,
    };
  } catch {
    return {
      ok: false,
      message: "Erreur réseau lors du ralliement du profil.",
    };
  }
}

export function deleteCasualGameFromStore(gameId: string): CasualGameRecord[] {
  const current = readCasualGames();
  const target = current.find((g) => g.id === gameId);
  if (
    target !== undefined &&
    target.localOnly !== true &&
    target.deals.length >= 2
  ) {
    return current;
  }
  const next = writeCasualGames(current.filter((g) => g.id !== gameId));
  if (
    typeof window !== "undefined" &&
    target?.localOnly !== true &&
    !isNetworkSyncDisabled()
  ) {
    void fetch("/api/casual/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "delete_game", gameId }),
    }).catch(() => {});
  }
  return next;
}

function resolveEffectiveTournamentPlayerName(
  rawName: string,
  linkedAccount: string | null | undefined,
  playerAliases?: Readonly<Record<string, string>>,
): string {
  if (
    linkedAccount !== undefined &&
    linkedAccount !== null &&
    linkedAccount.trim().length > 0
  ) {
    return resolveCanonicalPlayerName(linkedAccount, playerAliases);
  }
  return resolveCanonicalPlayerName(rawName, playerAliases);
}

const TOURNAMENT_PHASE_ORDER: Readonly<Record<TournamentMatchPhase, number>> = {
  pool: 0,
  round_of_16: 1,
  quarterfinals: 2,
  semifinals: 3,
  final: 4,
};

// Evite le double-comptage si un tournoi archive traine encore dans le live state
function collectRankedTournamentSnapshots(
  tournamentState: UnifiedTournamentState,
  archivedSnapshots?: readonly UnifiedTournamentState[],
): UnifiedTournamentState[] {
  const result: UnifiedTournamentState[] = [];
  const seenKeys = new Set<string>();

  const pushUnique = (snap: UnifiedTournamentState | null | undefined) => {
    if (
      snap === null ||
      snap === undefined ||
      !Array.isArray(snap.teams) ||
      snap.teams.length === 0 ||
      isUploadedNonRankedExcelTournament(snap)
    ) {
      return;
    }
    const titleKey = normalizeComparisonKey(snap.tournament.title || "");
    const dateKey = (snap.tournament.eventDate || "").trim();
    let dedupeKey = `${titleKey}::${dateKey}`;
    if (dateKey.length === 0) {
      dedupeKey = `${titleKey}::${snap.matches.length}`;
    }
    if (seenKeys.has(dedupeKey)) {
      return;
    }
    seenKeys.add(dedupeKey);
    result.push(snap);
  };

  if (archivedSnapshots !== undefined) {
    for (const snap of archivedSnapshots) {
      pushUnique(snap);
    }
  }
  pushUnique(tournamentState);
  return result;
}

function sortTournamentMatchesByPhase(
  matches: readonly UnifiedMatchRecord[],
): UnifiedMatchRecord[] {
  return [...matches].sort((a, b) => {
    const phaseA = TOURNAMENT_PHASE_ORDER[a.phase] ?? 99;
    const phaseB = TOURNAMENT_PHASE_ORDER[b.phase] ?? 99;
    if (phaseA !== phaseB) {
      return phaseA - phaseB;
    }
    if (a.roundNumber !== b.roundNumber) {
      return a.roundNumber - b.roundNumber;
    }
    return (a.bracketSlot ?? 0) - (b.bracketSlot ?? 0);
  });
}

function formatTournamentPhaseLabel(phase: TournamentMatchPhase): string {
  if (phase === "pool") {
    return "Poules";
  }
  if (phase === "round_of_16") {
    return "8e de finale";
  }
  if (phase === "quarterfinals") {
    return "Quart de finale";
  }
  if (phase === "semifinals") {
    return "Demi-finale";
  }
  return "Finale";
}

/**
 * Construit l'annuaire auto-alimente des joueurs de l'ecole a partir de l'annuaire ENSEIRB,
 * des tournois et de toutes les parties libres enregistrees au BAR.
 */
export function collectKnownSchoolPlayers(
  tournamentState: UnifiedTournamentState,
  casualGames: readonly CasualGameRecord[],
  directoryEntries?: readonly SchoolPlayerDirectoryEntry[],
): string[] {
  const byKey = new Map<string, string>();
  const register = (raw: string) => {
    const clean = sanitizePlainName(raw);
    const key = normalizeComparisonKey(clean);
    if (key.length > 0 && !byKey.has(key)) {
      byKey.set(key, clean);
    }
  };

  const dir = directoryEntries ?? readPlayerDirectory();
  for (const entry of dir) {
    register(entry.name);
  }
  for (const t of tournamentState.teams) {
    register(resolveEffectiveTournamentPlayerName(t.player1Name, t.player1LinkedAccount));
    register(resolveEffectiveTournamentPlayerName(t.player2Name, t.player2LinkedAccount));
  }
  for (const g of casualGames) {
    if (g.localOnly === true) {
      continue;
    }
    register(g.teamA[0]);
    register(g.teamA[1]);
    register(g.teamB[0]);
    register(g.teamB[1]);
  }

  return Array.from(byKey.values()).sort((a, b) => a.localeCompare(b, "fr"));
}

/**
 * Retourne toutes les parties libres auxquelles un joueur a participe (historique mutuel).
 */
export function getCasualGamesForPlayer(
  games: readonly CasualGameRecord[],
  rawQuery: string,
): CasualGameRecord[] {
  const q = normalizeComparisonKey(rawQuery);
  if (q.length === 0) {
    return [...games];
  }
  return games.filter((g) => {
    const players = [g.teamA[0], g.teamA[1], g.teamB[0], g.teamB[1]];
    for (const p of players) {
      if (normalizeComparisonKey(p).includes(q)) {
        return true;
      }
    }
    return false;
  });
}

interface InternalPlayerAcc {
  key: string;
  displayName: string;
  department: EnseirbDepartment;
  promoYear: EnseirbPromoYear;
  playStyle: string;
  addedByPseudo: string | null;
  gamesPlayed: number;
  gamesWon: number;
  gamesLost: number;
  currentStreak: number;
  casualGames: number;
  tournamentGames: number;
  pointsScored: number;
  pointsConceded: number;
  annualPoints: number;
  tournamentPoints: number;
  casualWinPoints: number;
  casualLossPenaltyPoints: number;
  capotsCount: number;
  generalesCount: number;
  coinchesCount: number;
  partners: Map<string, { name: string; wins: number; games: number }>;
  opponentsLostTo: Map<string, { name: string; losses: number; wins: number; games: number }>;
}

// Formule Elo facon echecs importee depuis @/lib/casual/elo-engine

export interface EloSideRange {
  winMin: number;
  winMax: number;
  lossMin: number;
  lossMax: number;
}

export interface EloStakesPreview {
  teamAElo: number;
  teamBElo: number;
  winChanceAPercent: number;
  winChanceBPercent: number;
  kFactor: number;
  countsElo: boolean;
  sideA: EloSideRange;
  sideB: EloSideRange;
  currentMarginLabel: string | null;
  currentIfLeaderWins: { leader: "team_a" | "team_b"; gain: number; loss: number } | null;
}

/**
 * Apercu de l'enjeu Elo AVANT / PENDANT une partie (facon chess.com) :
 * Elo moyen de chaque duo, chances de victoire, et fourchette gain/perte
 * selon l'ecart final (victoire serree x0.75 -> ecrasement x1.5).
 */
export function previewEloStakes(params: {
  teamAElo: number;
  teamBElo: number;
  targetScore: number | null;
  currentScoreA?: number;
  currentScoreB?: number;
}): EloStakesPreview {
  let projected = 1000;
  if (params.targetScore !== null) {
    projected = params.targetScore;
  }
  const closeLoser = Math.max(0, projected - 1);
  const crushedLoser = Math.round(projected * 0.35);

  const run = (scoreA: number, scoreB: number, winner: "team_a" | "team_b") =>
    computeEloMatchDeltas({
      teamAElo: params.teamAElo,
      teamBElo: params.teamBElo,
      scoreA,
      scoreB,
      winnerSide: winner,
      isTournament: false,
      isFinal: false,
    });

  const aWinsClose = run(projected, closeLoser, "team_a");
  const aWinsBig = run(projected, crushedLoser, "team_a");
  const bWinsClose = run(closeLoser, projected, "team_b");
  const bWinsBig = run(crushedLoser, projected, "team_b");

  const kFactor = computeMatchKFactor({
    maxScore: projected,
    isTournament: false,
    isFinal: false,
  });
  const expectedA = computeExpectedEloScore(params.teamAElo, params.teamBElo);
  const chanceA = Math.round(expectedA * 100);

  // Projection si la partie se termine avec l'ecart actuel
  let currentMarginLabel: string | null = null;
  let currentIfLeaderWins: EloStakesPreview["currentIfLeaderWins"] = null;
  const curA = params.currentScoreA ?? 0;
  const curB = params.currentScoreB ?? 0;
  if (curA !== curB && (curA > 0 || curB > 0)) {
    const lead = Math.abs(curA - curB);
    if (curA > curB) {
      const proj = run(projected, Math.max(0, projected - lead), "team_a");
      currentMarginLabel = getEloMarginTier(projected, Math.max(0, projected - lead)).label;
      currentIfLeaderWins = { leader: "team_a", gain: proj.deltaA, loss: proj.deltaB };
    } else {
      const proj = run(Math.max(0, projected - lead), projected, "team_b");
      currentMarginLabel = getEloMarginTier(Math.max(0, projected - lead), projected).label;
      currentIfLeaderWins = { leader: "team_b", gain: proj.deltaB, loss: proj.deltaA };
    }
  }

  return {
    teamAElo: Math.round(params.teamAElo),
    teamBElo: Math.round(params.teamBElo),
    winChanceAPercent: chanceA,
    winChanceBPercent: 100 - chanceA,
    kFactor,
    countsElo: aWinsClose.countsWinLoss,
    sideA: {
      winMin: aWinsClose.deltaA,
      winMax: aWinsBig.deltaA,
      lossMin: bWinsClose.deltaA,
      lossMax: bWinsBig.deltaA,
    },
    sideB: {
      winMin: bWinsClose.deltaB,
      winMax: bWinsBig.deltaB,
      lossMin: aWinsClose.deltaB,
      lossMax: aWinsBig.deltaB,
    },
    currentMarginLabel,
    currentIfLeaderWins,
  };
}

/**
 * Calcule le classement general INDIVIDUEL annuel combine (Elo 2v2 depart 1000, mode placement 3 parties).
 */
export function computeCombinedAnnualLeaderboard(
  casualGames: readonly CasualGameRecord[],
  tournamentState: UnifiedTournamentState,
  directoryEntries?: readonly SchoolPlayerDirectoryEntry[],
  archivedSnapshots?: readonly UnifiedTournamentState[],
  playerAliases?: Readonly<Record<string, string>>,
): PlayerAnnualStandingLive[] {
  const map = new Map<string, InternalPlayerAcc>();
  const dir = directoryEntries ?? readPlayerDirectory();
  const dirByKey = new Map<string, SchoolPlayerDirectoryEntry>();
  for (const entry of dir) {
    const canonName = resolveCanonicalPlayerName(entry.name, playerAliases);
    const canonKey = normalizeComparisonKey(canonName);
    if (canonKey.length > 0) {
      dirByKey.set(canonKey, {
        ...entry,
        name: canonName,
        normalizedKey: canonKey,
      });
    }
  }

  const ensurePlayer = (rawName: string): InternalPlayerAcc => {
    const clean = resolveCanonicalPlayerName(rawName, playerAliases);
    const key = normalizeComparisonKey(clean);
    const existing = map.get(key);
    if (existing !== undefined) {
      return existing;
    }
    const dirMeta = dirByKey.get(key);
    let department: EnseirbDepartment = "ENSEIRB";
    let promoYear: EnseirbPromoYear = "2A";
    let playStyle = "Joueur du BAR";
    let addedByPseudo: string | null = null;
    if (dirMeta !== undefined) {
      department = dirMeta.department;
      promoYear = dirMeta.promoYear;
      playStyle = dirMeta.playStyle;
      addedByPseudo = dirMeta.addedByPseudo;
    }

    const created: InternalPlayerAcc = {
      key,
      displayName: dirMeta?.name ?? clean,
      department,
      promoYear,
      playStyle,
      addedByPseudo,
      gamesPlayed: 0,
      gamesWon: 0,
      gamesLost: 0,
      currentStreak: 0,
      casualGames: 0,
      tournamentGames: 0,
      pointsScored: 0,
      pointsConceded: 0,
      annualPoints: INITIAL_ELO_RATING,
      tournamentPoints: 0,
      casualWinPoints: 0,
      casualLossPenaltyPoints: 0,
      capotsCount: 0,
      generalesCount: 0,
      coinchesCount: 0,
      partners: new Map(),
      opponentsLostTo: new Map(),
    };
    map.set(key, created);
    return created;
  };

  for (const entry of dir) {
    ensurePlayer(entry.name);
  }

  // Rassemble et deduplique les tournois (archives + actif) hors tournois Excel non classes
  const allTournaments = collectRankedTournamentSnapshots(
    tournamentState,
    archivedSnapshots,
  );

  // Detection automatique des homonymes au sein d'un meme tournoi
  // (ex. Maxence / Thomas vs Maxence / Ghezzouz, ou Mathis / Timeo vs Mathis / Showshow)
  function getDisambiguatedTeamPlayers(
    tState: UnifiedTournamentState,
    teamId: string,
  ): [string, string] | null {
    const team = findUnifiedTeam(tState.teams, teamId);
    if (team === null) {
      return null;
    }
    const p1Clean = resolveEffectiveTournamentPlayerName(
      team.player1Name,
      team.player1LinkedAccount,
      playerAliases,
    );
    const p2Clean = resolveEffectiveTournamentPlayerName(
      team.player2Name,
      team.player2LinkedAccount,
      playerAliases,
    );
    const p1Key = normalizeComparisonKey(p1Clean);
    const p2Key = normalizeComparisonKey(p2Clean);

    let p1Count = 0;
    let p2Count = 0;
    for (const other of tState.teams) {
      const o1 = normalizeComparisonKey(
        resolveEffectiveTournamentPlayerName(
          other.player1Name,
          other.player1LinkedAccount,
          playerAliases,
        ),
      );
      const o2 = normalizeComparisonKey(
        resolveEffectiveTournamentPlayerName(
          other.player2Name,
          other.player2LinkedAccount,
          playerAliases,
        ),
      );
      if (o1 === p1Key || o2 === p1Key) {
        p1Count += 1;
      }
      if (o1 === p2Key || o2 === p2Key) {
        p2Count += 1;
      }
    }

    let finalP1 = p1Clean;
    if (p1Count > 1 && p2Clean.length > 0) {
      finalP1 = `${p1Clean} (${p2Clean})`;
    }
    let finalP2 = p2Clean;
    if (p2Count > 1 && p1Clean.length > 0) {
      finalP2 = `${p2Clean} (${p1Clean})`;
    }
    return [finalP1, finalP2];
  }

  for (const tState of allTournaments) {
    for (const team of tState.teams) {
      const pair = getDisambiguatedTeamPlayers(tState, team.id);
      if (pair !== null) {
        if (pair[0].length > 0) {
          ensurePlayer(pair[0]);
        }
        if (pair[1].length > 0) {
          ensurePlayer(pair[1]);
        }
      }
    }
  }

  const recordOutcome = (params: {
    sideA: [string, string];
    sideB: [string, string];
    scoreA: number;
    scoreB: number;
    winnerSide: "team_a" | "team_b";
    isTournament: boolean;
    isKnockout: boolean;
    isFinal: boolean;
    tournamentPhase: TournamentMatchPhase | null;
    capots: number;
    generales: number;
    coinches: number;
    sameQuartetGameNumber?: number;
  }) => {
    const allFourKeys = new Set([
      normalizeComparisonKey(
        resolveCanonicalPlayerName(params.sideA[0], playerAliases),
      ),
      normalizeComparisonKey(
        resolveCanonicalPlayerName(params.sideA[1], playerAliases),
      ),
      normalizeComparisonKey(
        resolveCanonicalPlayerName(params.sideB[0], playerAliases),
      ),
      normalizeComparisonKey(
        resolveCanonicalPlayerName(params.sideB[1], playerAliases),
      ),
    ]);
    // Anti-triche : un meme joueur ne peut pas jouer contre lui-meme ou occuper 2 places a la table
    if (!params.isTournament && allFourKeys.size < 4) {
      return;
    }

    // Recupere les profils avant le match pour calculer l'Elo moyen de chaque duo
    let accA0: InternalPlayerAcc | null = null;
    if (params.sideA[0].length > 0) {
      accA0 = ensurePlayer(params.sideA[0]);
    }
    let accA1: InternalPlayerAcc | null = null;
    if (params.sideA[1].length > 0) {
      accA1 = ensurePlayer(params.sideA[1]);
    }
    let accB0: InternalPlayerAcc | null = null;
    if (params.sideB[0].length > 0) {
      accB0 = ensurePlayer(params.sideB[0]);
    }
    let accB1: InternalPlayerAcc | null = null;
    if (params.sideB[1].length > 0) {
      accB1 = ensurePlayer(params.sideB[1]);
    }

    let eloA0 = INITIAL_ELO_RATING;
    if (accA0 !== null) {
      eloA0 = accA0.annualPoints;
    }
    let eloA1 = INITIAL_ELO_RATING;
    if (accA1 !== null) {
      eloA1 = accA1.annualPoints;
    }
    let eloB0 = INITIAL_ELO_RATING;
    if (accB0 !== null) {
      eloB0 = accB0.annualPoints;
    }
    let eloB1 = INITIAL_ELO_RATING;
    if (accB1 !== null) {
      eloB1 = accB1.annualPoints;
    }

    const teamAElo = (eloA0 + eloA1) / 2;
    const teamBElo = (eloB0 + eloB1) / 2;

    const winsA0 = accA0?.gamesWon ?? 0;
    const winsA1 = accA1?.gamesWon ?? 0;
    const winsB0 = accB0?.gamesWon ?? 0;
    const winsB1 = accB1?.gamesWon ?? 0;
    let leaderMaxWins = 0;
    map.forEach((pAcc) => {
      if (pAcc.gamesWon > leaderMaxWins) {
        leaderMaxWins = pAcc.gamesWon;
      }
    });

    const eloResult = computeEloMatchDeltas({
      teamAElo,
      teamBElo,
      teamAPlayers: [eloA0, eloA1],
      teamBPlayers: [eloB0, eloB1],
      teamAPlayerWins: [winsA0, winsA1],
      teamBPlayerWins: [winsB0, winsB1],
      leaderMaxWins,
      scoreA: params.scoreA,
      scoreB: params.scoreB,
      winnerSide: params.winnerSide,
      isTournament: params.isTournament,
      isFinal: params.isFinal,
      tournamentPhase: params.tournamentPhase,
      sameQuartetGameNumber: params.sameQuartetGameNumber,
    });

    const sides: Array<{
      players: [string, string];
      opponents: [string, string];
      scored: number;
      conceded: number;
      won: boolean;
      playerDeltas: [number, number];
    }> = [
      {
        players: params.sideA,
        opponents: params.sideB,
        scored: params.scoreA,
        conceded: params.scoreB,
        won: params.winnerSide === "team_a",
        playerDeltas: eloResult.playerDeltasA,
      },
      {
        players: params.sideB,
        opponents: params.sideA,
        scored: params.scoreB,
        conceded: params.scoreA,
        won: params.winnerSide === "team_b",
        playerDeltas: eloResult.playerDeltasB,
      },
    ];

    for (const side of sides) {
      for (let i = 0; i < 2; i += 1) {
        const playerName = side.players[i] ?? "";
        const partnerName = side.players[1 - i] ?? "";
        if (playerName.length === 0) {
          continue;
        }
        const playerDelta = side.playerDeltas[i] ?? 0;
        const acc = ensurePlayer(playerName);
        acc.pointsScored += side.scored;
        acc.pointsConceded += side.conceded;

        if (!params.isTournament && !eloResult.countsWinLoss) {
          continue;
        }

        acc.gamesPlayed += 1;

        if (params.isTournament) {
          acc.tournamentGames += 1;
        } else {
          acc.casualGames += 1;
          acc.annualPoints = Math.max(100, acc.annualPoints + playerDelta);
          if (playerDelta >= 0) {
            acc.casualWinPoints += playerDelta;
          } else {
            acc.casualLossPenaltyPoints += Math.abs(playerDelta);
          }
        }

        if (side.won) {
          acc.gamesWon += 1;
          acc.currentStreak += 1;
          acc.capotsCount += params.capots;
          acc.generalesCount += params.generales;
          acc.coinchesCount += params.coinches;
        } else {
          acc.gamesLost += 1;
          acc.currentStreak = 0;
        }

        const partnerKey = normalizeComparisonKey(partnerName);
        if (partnerKey.length > 0) {
          const pStat = acc.partners.get(partnerKey) ?? {
            name: sanitizePlainName(partnerName),
            wins: 0,
            games: 0,
          };
          pStat.games += 1;
          if (side.won) {
            pStat.wins += 1;
          }
          acc.partners.set(partnerKey, pStat);
        }

        for (const oppName of side.opponents) {
          const oppKey = normalizeComparisonKey(oppName);
          if (oppKey.length === 0) {
            continue;
          }
          const oStat = acc.opponentsLostTo.get(oppKey) ?? {
            name: sanitizePlainName(oppName),
            losses: 0,
            wins: 0,
            games: 0,
          };
          oStat.games += 1;
          if (side.won) {
            oStat.wins += 1;
          } else {
            oStat.losses += 1;
          }
          acc.opponentsLostTo.set(oppKey, oStat);
        }
      }
    }
  };

  // 1. Parties libres terminees au BAR triees chronologiquement (pour le calcul Elo exact)
  const quartetDayCounter = new Map<string, number>();
  const orderedCasual = [...casualGames].sort((a, b) => {
    const timeA = a.completedAt ?? a.createdAt ?? "";
    const timeB = b.completedAt ?? b.createdAt ?? "";
    return timeA.localeCompare(timeB);
  });
  for (const game of orderedCasual) {
    if (game.localOnly === true || game.status !== "completed") {
      continue;
    }
    const reachesRankedThreshold = Math.max(game.scoreA, game.scoreB) >= 500;
    if (reachesRankedThreshold && game.winnerSide === null) {
      continue;
    }
    let nextQuartetCount = 1;
    if (reachesRankedThreshold) {
      const dayKey = (game.createdAt ?? "").slice(0, 10);
      const sortedPlayers = [
        normalizeComparisonKey(
          resolveCanonicalPlayerName(game.teamA[0], playerAliases),
        ),
        normalizeComparisonKey(
          resolveCanonicalPlayerName(game.teamA[1], playerAliases),
        ),
        normalizeComparisonKey(
          resolveCanonicalPlayerName(game.teamB[0], playerAliases),
        ),
        normalizeComparisonKey(
          resolveCanonicalPlayerName(game.teamB[1], playerAliases),
        ),
      ]
        .sort()
        .join("::");
      const quartetKey = `${dayKey}::${sortedPlayers}`;
      nextQuartetCount = (quartetDayCounter.get(quartetKey) ?? 0) + 1;
      quartetDayCounter.set(quartetKey, nextQuartetCount);
    }

    let capots = 0;
    let generales = 0;
    let coinches = 0;
    for (const d of game.deals) {
      if (d.specialTag === "capot") {
        capots += 1;
      } else if (d.specialTag === "generale") {
        generales += 1;
      } else if (d.specialTag === "coinche" || d.specialTag === "surcoinche") {
        coinches += 1;
      }
    }
    let resolvedWinnerSide: "team_a" | "team_b" = "team_a";
    if (game.winnerSide === "team_b") {
      resolvedWinnerSide = "team_b";
    }
    recordOutcome({
      sideA: game.teamA,
      sideB: game.teamB,
      scoreA: game.scoreA,
      scoreB: game.scoreB,
      winnerSide: resolvedWinnerSide,
      isTournament: false,
      isKnockout: false,
      isFinal: false,
      tournamentPhase: null,
      capots,
      generales,
      coinches,
      sameQuartetGameNumber: nextQuartetCount,
    });
  }

  // 2. Matchs de tournois officiels Coinch'Eirb (archives + actif, tries par phase)
  for (const tState of allTournaments) {
    for (const match of sortTournamentMatchesByPhase(tState.matches)) {
      if (
        (match.status !== "completed" && match.status !== "forfeit") ||
        match.winnerTeamId === null ||
        match.teamAId === null ||
        match.teamBId === null
      ) {
        continue;
      }
      const pairA = getDisambiguatedTeamPlayers(tState, match.teamAId);
      const pairB = getDisambiguatedTeamPlayers(tState, match.teamBId);
      if (pairA === null || pairB === null) {
        continue;
      }
      let winnerSide: "team_a" | "team_b" = "team_a";
      if (match.winnerTeamId === match.teamBId) {
        winnerSide = "team_b";
      }
      let capots = 0;
      let generales = 0;
      let coinches = 0;
      for (const d of match.deals) {
        if (
          d.specialAnnouncement === "capot" &&
          d.announcementOutcome === "passed"
        ) {
          capots += 1;
        } else if (
          d.specialAnnouncement === "generale" &&
          d.announcementOutcome === "passed"
        ) {
          generales += 1;
        } else if (
          (d.specialAnnouncement === "coinche" ||
            d.specialAnnouncement === "surcoinche") &&
          d.announcementOutcome === "passed"
        ) {
          coinches += 1;
        }
      }

      recordOutcome({
        sideA: pairA,
        sideB: pairB,
        scoreA: match.scoreTeamA,
        scoreB: match.scoreTeamB,
        winnerSide,
        isTournament: true,
        isKnockout: match.phase !== "pool",
        isFinal: match.phase === "final",
        tournamentPhase: match.phase,
        capots,
        generales,
        coinches,
      });
    }

    // Bareme fixe non cumulatif : un seul delta par tournoi selon le stade final atteint
    const stagesByTeam = resolveTournamentTeamStages({
      teams: tState.teams,
      matches: tState.matches,
      tournamentStatus: tState.tournament.status,
    });
    for (const [teamId, stage] of stagesByTeam.entries()) {
      const pair = getDisambiguatedTeamPlayers(tState, teamId);
      if (pair === null) {
        continue;
      }
      const stageDelta = ELO_TOURNAMENT_STAGE_DELTAS[stage];
      for (const playerName of pair) {
        if (playerName.length === 0) {
          continue;
        }
        const acc = ensurePlayer(playerName);
        acc.annualPoints = Math.max(100, acc.annualPoints + stageDelta);
        acc.tournamentPoints += stageDelta;
      }
    }
  }

  const list: PlayerAnnualStandingLive[] = [];
  for (const acc of map.values()) {
    let bestPartner: { name: string; wins: number; games: number } | null = null;
    for (const p of acc.partners.values()) {
      if (
        bestPartner === null ||
        p.wins > bestPartner.wins ||
        (p.wins === bestPartner.wins && p.games > bestPartner.games)
      ) {
        bestPartner = p;
      }
    }

    let nemesis: { name: string; losses: number; games: number } | null = null;
    let favoriteVictim: { name: string; wins: number; games: number } | null =
      null;
    for (const o of acc.opponentsLostTo.values()) {
      if (o.losses > 0) {
        if (
          nemesis === null ||
          o.losses > nemesis.losses ||
          (o.losses === nemesis.losses && o.games < nemesis.games)
        ) {
          nemesis = { name: o.name, losses: o.losses, games: o.games };
        }
      }
      if (o.wins > 0) {
        if (
          favoriteVictim === null ||
          o.wins > favoriteVictim.wins ||
          (o.wins === favoriteVictim.wins && o.games < favoriteVictim.games)
        ) {
          favoriteVictim = { name: o.name, wins: o.wins, games: o.games };
        }
      }
    }

    let winRatePercent = 0;
    if (acc.gamesPlayed > 0) {
      winRatePercent = Math.round((acc.gamesWon * 100) / acc.gamesPlayed);
    }

    list.push({
      rank: 0,
      isPlaced: acc.casualGames >= PLACEMENT_MIN_GAMES,
      playerKey: acc.key,
      displayName: acc.displayName,
      department: acc.department,
      promoYear: acc.promoYear,
      playStyle: acc.playStyle,
      addedByPseudo: acc.addedByPseudo,
      annualPoints: acc.annualPoints,
      netBalance: acc.pointsScored - acc.pointsConceded,
      gamesPlayed: acc.gamesPlayed,
      gamesWon: acc.gamesWon,
      gamesLost: acc.gamesLost,
      winRatePercent,
      currentStreak: acc.currentStreak,
      casualGames: acc.casualGames,
      tournamentGames: acc.tournamentGames,
      pointsScored: acc.pointsScored,
      pointsConceded: acc.pointsConceded,
      capotsCount: acc.capotsCount,
      generalesCount: acc.generalesCount,
      coinchesCount: acc.coinchesCount,
      tournamentPoints: acc.tournamentPoints,
      casualWinPoints: acc.casualWinPoints,
      casualLossPenaltyPoints: acc.casualLossPenaltyPoints,
      bestPartner,
      nemesis,
      favoriteVictim,
    });
  }

  list.sort((a, b) => {
    // Placement uniquement sur les vraies parties au BAR
    if (a.isPlaced !== b.isPlaced) {
      if (a.isPlaced) {
        return -1;
      }
      return 1;
    }
    if (!a.isPlaced) {
      if (b.casualGames !== a.casualGames) {
        return b.casualGames - a.casualGames;
      }
      if (b.annualPoints !== a.annualPoints) {
        return b.annualPoints - a.annualPoints;
      }
      if (b.gamesPlayed !== a.gamesPlayed) {
        return b.gamesPlayed - a.gamesPlayed;
      }
    }
    if (b.annualPoints !== a.annualPoints) {
      return b.annualPoints - a.annualPoints;
    }
    if (b.gamesWon !== a.gamesWon) {
      return b.gamesWon - a.gamesWon;
    }
    if (b.winRatePercent !== a.winRatePercent) {
      return b.winRatePercent - a.winRatePercent;
    }
    if (b.netBalance !== a.netBalance) {
      return b.netBalance - a.netBalance;
    }
    return a.displayName.localeCompare(b.displayName, "fr");
  });

  let placedRank = 0;
  return list.map((item) => {
    if (item.isPlaced) {
      placedRank += 1;
      return {
        ...item,
        rank: placedRank,
      };
    }
    return {
      ...item,
      rank: 0,
    };
  });
}

interface InternalTeamAcc {
  teamKey: string;
  player1Name: string;
  player2Name: string;
  teamNickname: string | null;
  promotionLabel: string;
  teamPoints: number;
  matchesPlayed: number;
  matchesWon: number;
  matchesLost: number;
  tournamentMatchesPlayed: number;
  tournamentMatchesWon: number;
  casualMatchesPlayed: number;
  casualMatchesWon: number;
  tournamentsFinalWon: number;
  pointsScored: number;
  pointsConceded: number;
  capotsCount: number;
  generalesCount: number;
  coinchesCount: number;
  currentWinStreak: number;
  bestWinStreak: number;
}

function makeCanonicalPairKey(
  nameA: string,
  nameB: string,
  playerAliases?: Readonly<Record<string, string>>,
): {
  key: string;
  ordered: [string, string];
} {
  const cleanA = resolveCanonicalPlayerName(nameA, playerAliases);
  const cleanB = resolveCanonicalPlayerName(nameB, playerAliases);
  const keyA = normalizeComparisonKey(cleanA);
  const keyB = normalizeComparisonKey(cleanB);
  if (keyA.localeCompare(keyB, "fr") <= 0) {
    return { key: `${keyA}::${keyB}`, ordered: [cleanA, cleanB] };
  }
  return { key: `${keyB}::${keyA}`, ordered: [cleanB, cleanA] };
}

/**
 * Calcule le CLASSEMENT EN EQUIPE (Binomes ENSEIRB) :
 * Identifie quelles sont les equipes / paires de joueurs qui gagnent le plus a l'ENSEIRB
 * en cumulant les tournois officiels et les parties libres au BAR.
 */
export function computeEnseirbTeamLeaderboard(
  casualGames: readonly CasualGameRecord[],
  tournamentState: UnifiedTournamentState,
  directoryEntries?: readonly SchoolPlayerDirectoryEntry[],
  archivedSnapshots?: readonly UnifiedTournamentState[],
  playerAliases?: Readonly<Record<string, string>>,
): TeamAnnualStandingLive[] {
  const map = new Map<string, InternalTeamAcc>();
  const dir = directoryEntries ?? readPlayerDirectory();
  const dirByKey = new Map<string, SchoolPlayerDirectoryEntry>();
  for (const entry of dir) {
    const canonName = resolveCanonicalPlayerName(entry.name, playerAliases);
    const canonKey = normalizeComparisonKey(canonName);
    if (canonKey.length > 0) {
      dirByKey.set(canonKey, {
        ...entry,
        name: canonName,
        normalizedKey: canonKey,
      });
    }
  }

  const ensureTeam = (
    rawP1: string,
    rawP2: string,
    optionalNickname?: string | null,
    optionalPromo?: string | null,
  ): InternalTeamAcc | null => {
    const clean1 = resolveCanonicalPlayerName(rawP1, playerAliases);
    const clean2 = resolveCanonicalPlayerName(rawP2, playerAliases);
    if (clean1.length === 0 || clean2.length === 0) {
      return null;
    }
    const canonical = makeCanonicalPairKey(clean1, clean2, playerAliases);
    const existing = map.get(canonical.key);
    if (existing !== undefined) {
      if (
        existing.teamNickname === null &&
        optionalNickname !== undefined &&
        optionalNickname !== null &&
        optionalNickname.trim().length > 0
      ) {
        existing.teamNickname = optionalNickname.trim();
      }
      return existing;
    }

    const p1Meta = dirByKey.get(normalizeComparisonKey(canonical.ordered[0]));
    const p2Meta = dirByKey.get(normalizeComparisonKey(canonical.ordered[1]));
    let promoLabel = optionalPromo ?? "ENSEIRB-MATMECA";
    if (p1Meta !== undefined && p2Meta !== undefined) {
      promoLabel = `${p1Meta.promoYear} ${p1Meta.department} · ${p2Meta.promoYear} ${p2Meta.department}`;
    } else if (p1Meta !== undefined) {
      promoLabel = `${p1Meta.promoYear} ${p1Meta.department}`;
    } else if (p2Meta !== undefined) {
      promoLabel = `${p2Meta.promoYear} ${p2Meta.department}`;
    }

    const created: InternalTeamAcc = {
      teamKey: canonical.key,
      player1Name: canonical.ordered[0],
      player2Name: canonical.ordered[1],
      teamNickname: optionalNickname ?? null,
      promotionLabel: promoLabel,
      teamPoints: INITIAL_ELO_RATING,
      matchesPlayed: 0,
      matchesWon: 0,
      matchesLost: 0,
      tournamentMatchesPlayed: 0,
      tournamentMatchesWon: 0,
      casualMatchesPlayed: 0,
      casualMatchesWon: 0,
      tournamentsFinalWon: 0,
      pointsScored: 0,
      pointsConceded: 0,
      capotsCount: 0,
      generalesCount: 0,
      coinchesCount: 0,
      currentWinStreak: 0,
      bestWinStreak: 0,
    };
    map.set(canonical.key, created);
    return created;
  };

  const allTournaments = collectRankedTournamentSnapshots(
    tournamentState,
    archivedSnapshots,
  );

  // 1. Pre-enregistre tous les binomes inscrits aux tournois
  for (const tState of allTournaments) {
    for (const t of tState.teams) {
      const nick = formatOptionalTeamNickname(
        t.teamName,
        t.player1Name,
        t.player2Name,
      );
      const effP1 = resolveEffectiveTournamentPlayerName(
        t.player1Name,
        t.player1LinkedAccount,
        playerAliases,
      );
      const effP2 = resolveEffectiveTournamentPlayerName(
        t.player2Name,
        t.player2LinkedAccount,
        playerAliases,
      );
      ensureTeam(effP1, effP2, nick, t.promotionLabel);
    }
  }

  const recordTeamMatch = (params: {
    pairA: [string, string];
    pairB: [string, string];
    nickA: string | null;
    nickB: string | null;
    scoreA: number;
    scoreB: number;
    winnerSide: "team_a" | "team_b";
    isTournament: boolean;
    isKnockout: boolean;
    isFinal: boolean;
    tournamentPhase: TournamentMatchPhase | null;
    capotsA: number;
    capotsB: number;
    generalesA: number;
    generalesB: number;
    coinchesA: number;
    coinchesB: number;
  }) => {
    const accA = ensureTeam(params.pairA[0], params.pairA[1], params.nickA);
    const accB = ensureTeam(params.pairB[0], params.pairB[1], params.nickB);
    let teamAElo = INITIAL_ELO_RATING;
    if (accA !== null) {
      teamAElo = accA.teamPoints;
    }
    let teamBElo = INITIAL_ELO_RATING;
    if (accB !== null) {
      teamBElo = accB.teamPoints;
    }

    const eloResult = computeEloMatchDeltas({
      teamAElo,
      teamBElo,
      scoreA: params.scoreA,
      scoreB: params.scoreB,
      winnerSide: params.winnerSide,
      isTournament: params.isTournament,
      isFinal: params.isFinal,
      tournamentPhase: params.tournamentPhase,
    });

    const applySide = (
      acc: InternalTeamAcc | null,
      scored: number,
      conceded: number,
      won: boolean,
      eloDelta: number,
      capots: number,
      generales: number,
      coinches: number,
    ) => {
      if (acc === null) {
        return;
      }
      acc.pointsScored += scored;
      acc.pointsConceded += conceded;

      if (!params.isTournament && !eloResult.countsWinLoss) {
        return;
      }

      acc.matchesPlayed += 1;
      acc.capotsCount += capots;
      acc.generalesCount += generales;
      acc.coinchesCount += coinches;

      if (params.isTournament) {
        acc.tournamentMatchesPlayed += 1;
      } else {
        acc.teamPoints = Math.max(100, acc.teamPoints + eloDelta);
        acc.casualMatchesPlayed += 1;
      }

      if (won) {
        acc.matchesWon += 1;
        acc.currentWinStreak += 1;
        if (acc.currentWinStreak > acc.bestWinStreak) {
          acc.bestWinStreak = acc.currentWinStreak;
        }
        if (params.isTournament) {
          acc.tournamentMatchesWon += 1;
          if (params.isFinal) {
            acc.tournamentsFinalWon += 1;
          }
        } else {
          acc.casualMatchesWon += 1;
        }
      } else {
        acc.matchesLost += 1;
        acc.currentWinStreak = 0;
      }
    };

    applySide(
      accA,
      params.scoreA,
      params.scoreB,
      params.winnerSide === "team_a",
      eloResult.deltaA,
      params.capotsA,
      params.generalesA,
      params.coinchesA,
    );
    applySide(
      accB,
      params.scoreB,
      params.scoreA,
      params.winnerSide === "team_b",
      eloResult.deltaB,
      params.capotsB,
      params.generalesB,
      params.coinchesB,
    );
  };

  // 2. Parties libres au BAR triees chronologiquement
  const orderedCasual = [...casualGames].sort((a, b) => {
    const timeA = a.completedAt ?? a.createdAt ?? "";
    const timeB = b.completedAt ?? b.createdAt ?? "";
    return timeA.localeCompare(timeB);
  });
  for (const game of orderedCasual) {
    if (game.localOnly === true || game.status !== "completed") {
      continue;
    }
    const reachesRankedThreshold = Math.max(game.scoreA, game.scoreB) >= 500;
    if (reachesRankedThreshold && game.winnerSide === null) {
      continue;
    }
    let capotsA = 0;
    let capotsB = 0;
    let generalesA = 0;
    let generalesB = 0;
    let coinchesA = 0;
    let coinchesB = 0;

    for (const d of game.deals) {
      const aWonDeal = d.pointsTeamA >= d.pointsTeamB;
      if (d.specialTag === "capot") {
        if (aWonDeal) {
          capotsA += 1;
        } else {
          capotsB += 1;
        }
      } else if (d.specialTag === "generale") {
        if (aWonDeal) {
          generalesA += 1;
        } else {
          generalesB += 1;
        }
      } else if (d.specialTag === "coinche" || d.specialTag === "surcoinche") {
        if (aWonDeal) {
          coinchesA += 1;
        } else {
          coinchesB += 1;
        }
      }
    }

    let resolvedWinnerSide: "team_a" | "team_b" = "team_a";
    if (game.winnerSide === "team_b") {
      resolvedWinnerSide = "team_b";
    }
    recordTeamMatch({
      pairA: game.teamA,
      pairB: game.teamB,
      nickA: null,
      nickB: null,
      scoreA: game.scoreA,
      scoreB: game.scoreB,
      winnerSide: resolvedWinnerSide,
      isTournament: false,
      isKnockout: false,
      isFinal: false,
      tournamentPhase: null,
      capotsA,
      capotsB,
      generalesA,
      generalesB,
      coinchesA,
      coinchesB,
    });
  }

  // 3. Matchs de tournois officiels Coinch'Eirb (archives + actif, tries par phase)
  for (const tState of allTournaments) {
    for (const match of sortTournamentMatchesByPhase(tState.matches)) {
      if (
        (match.status !== "completed" && match.status !== "forfeit") ||
        match.winnerTeamId === null
      ) {
        continue;
      }
      const teamA = findUnifiedTeam(tState.teams, match.teamAId);
      const teamB = findUnifiedTeam(tState.teams, match.teamBId);
      if (teamA === null || teamB === null) {
        continue;
      }

      let winnerSide: "team_a" | "team_b" = "team_a";
      if (match.winnerTeamId === teamB.id) {
        winnerSide = "team_b";
      }

      let capotsA = 0;
      let capotsB = 0;
      let generalesA = 0;
      let generalesB = 0;
      let coinchesA = 0;
      let coinchesB = 0;

      for (const d of match.deals) {
        const aWonDeal = d.pointsTeamA >= d.pointsTeamB;
        if (
          d.specialAnnouncement === "capot" &&
          d.announcementOutcome === "passed"
        ) {
          if (aWonDeal) {
            capotsA += 1;
          } else {
            capotsB += 1;
          }
        } else if (
          d.specialAnnouncement === "generale" &&
          d.announcementOutcome === "passed"
        ) {
          if (aWonDeal) {
            generalesA += 1;
          } else {
            generalesB += 1;
          }
        } else if (
          (d.specialAnnouncement === "coinche" ||
            d.specialAnnouncement === "surcoinche") &&
          d.announcementOutcome === "passed"
        ) {
          if (aWonDeal) {
            coinchesA += 1;
          } else {
            coinchesB += 1;
          }
        }
      }

      const nickA = formatOptionalTeamNickname(
        teamA.teamName,
        teamA.player1Name,
        teamA.player2Name,
      );
      const nickB = formatOptionalTeamNickname(
        teamB.teamName,
        teamB.player1Name,
        teamB.player2Name,
      );

      const pA1 = resolveEffectiveTournamentPlayerName(
        teamA.player1Name,
        teamA.player1LinkedAccount,
        playerAliases,
      );
      const pA2 = resolveEffectiveTournamentPlayerName(
        teamA.player2Name,
        teamA.player2LinkedAccount,
        playerAliases,
      );
      const pB1 = resolveEffectiveTournamentPlayerName(
        teamB.player1Name,
        teamB.player1LinkedAccount,
        playerAliases,
      );
      const pB2 = resolveEffectiveTournamentPlayerName(
        teamB.player2Name,
        teamB.player2LinkedAccount,
        playerAliases,
      );

      recordTeamMatch({
        pairA: [pA1, pA2],
        pairB: [pB1, pB2],
        nickA,
        nickB,
        scoreA: match.scoreTeamA,
        scoreB: match.scoreTeamB,
        winnerSide,
        isTournament: true,
        isKnockout: match.phase !== "pool",
        isFinal: match.phase === "final",
        tournamentPhase: match.phase,
        capotsA,
        capotsB,
        generalesA,
        generalesB,
        coinchesA,
        coinchesB,
      });
    }

    // Bareme fixe non cumulatif : un seul delta par tournoi et par duo
    const stagesByTeam = resolveTournamentTeamStages({
      teams: tState.teams,
      matches: tState.matches,
      tournamentStatus: tState.tournament.status,
    });
    for (const [teamId, stage] of stagesByTeam.entries()) {
      const teamObj = findUnifiedTeam(tState.teams, teamId);
      if (teamObj === null) {
        continue;
      }
      const effP1 = resolveEffectiveTournamentPlayerName(
        teamObj.player1Name,
        teamObj.player1LinkedAccount,
        playerAliases,
      );
      const effP2 = resolveEffectiveTournamentPlayerName(
        teamObj.player2Name,
        teamObj.player2LinkedAccount,
        playerAliases,
      );
      const acc = ensureTeam(effP1, effP2);
      if (acc !== null) {
        const stageDelta = ELO_TOURNAMENT_STAGE_DELTAS[stage];
        acc.teamPoints = Math.max(100, acc.teamPoints + stageDelta);
      }
    }
  }

  const out: TeamAnnualStandingLive[] = [];
  for (const acc of map.values()) {
    let winRatePercent = 0;
    if (acc.matchesPlayed > 0) {
      winRatePercent = Math.round((acc.matchesWon * 100) / acc.matchesPlayed);
    }
    out.push({
      rank: 0,
      isPlaced: acc.casualMatchesPlayed >= DUO_PLACEMENT_MIN_GAMES,
      teamKey: acc.teamKey,
      player1Name: acc.player1Name,
      player2Name: acc.player2Name,
      pairLabel: formatPlayersPrimaryName(acc.player1Name, acc.player2Name),
      teamNickname: acc.teamNickname,
      promotionLabel: acc.promotionLabel,
      teamPoints: acc.teamPoints,
      matchesPlayed: acc.matchesPlayed,
      matchesWon: acc.matchesWon,
      matchesLost: acc.matchesLost,
      winRatePercent,
      tournamentMatchesPlayed: acc.tournamentMatchesPlayed,
      tournamentMatchesWon: acc.tournamentMatchesWon,
      casualMatchesPlayed: acc.casualMatchesPlayed,
      casualMatchesWon: acc.casualMatchesWon,
      tournamentsFinalWon: acc.tournamentsFinalWon,
      pointsScored: acc.pointsScored,
      pointsConceded: acc.pointsConceded,
      netBalance: acc.pointsScored - acc.pointsConceded,
      capotsCount: acc.capotsCount,
      generalesCount: acc.generalesCount,
      coinchesCount: acc.coinchesCount,
      currentWinStreak: acc.currentWinStreak,
      bestWinStreak: acc.bestWinStreak,
    });
  }

  out.sort((a, b) => {
    if (a.isPlaced !== b.isPlaced) {
      if (a.isPlaced) {
        return -1;
      }
      return 1;
    }
    if (!a.isPlaced && b.casualMatchesPlayed !== a.casualMatchesPlayed) {
      return b.casualMatchesPlayed - a.casualMatchesPlayed;
    }
    if (b.teamPoints !== a.teamPoints) {
      return b.teamPoints - a.teamPoints;
    }
    if (b.matchesWon !== a.matchesWon) {
      return b.matchesWon - a.matchesWon;
    }
    if (b.winRatePercent !== a.winRatePercent) {
      return b.winRatePercent - a.winRatePercent;
    }
    if (b.netBalance !== a.netBalance) {
      return b.netBalance - a.netBalance;
    }
    return a.pairLabel.localeCompare(b.pairLabel, "fr");
  });

  let placedTeamRank = 0;
  return out.map((item) => {
    if (item.isPlaced) {
      placedTeamRank += 1;
      return {
        ...item,
        rank: placedTeamRank,
      };
    }
    return {
      ...item,
      rank: 0,
    };
  });
}

/**
 * Construit l'historique complet match par match de chaque joueur avec :
 * - Elo avant, variation Elo (+/-) exacte sur ce match, Elo apres
 * - Suivi complet des donnes de chaque match (pour le menu deroulant accordeon)
 * - Etat de signalement eventuel (et lien vers la partie BAR pour signaler).
 */
export function computePlayerMatchHistoryMap(
  casualGames: readonly CasualGameRecord[],
  tournamentState: UnifiedTournamentState,
  archivedSnapshots?: readonly UnifiedTournamentState[],
  playerAliases?: Readonly<Record<string, string>>,
): Map<string, PlayerMatchHistoryEntry[]> {
  const historyByPlayer = new Map<string, PlayerMatchHistoryEntry[]>();
  const eloByPlayer = new Map<string, number>();
  const winsByPlayer = new Map<string, number>();

  const getPlayerKey = (rawName: string): string => {
    return normalizeComparisonKey(
      resolveCanonicalPlayerName(rawName, playerAliases),
    );
  };

  const getPlayerWins = (rawName: string): number => {
    const key = getPlayerKey(rawName);
    if (key.length === 0) {
      return 0;
    }
    return winsByPlayer.get(key) ?? 0;
  };

  const getLeaderMaxWins = (): number => {
    let maxW = 0;
    winsByPlayer.forEach((w) => {
      if (w > maxW) {
        maxW = w;
      }
    });
    return maxW;
  };

  const getPlayerElo = (rawName: string): number => {
    const key = getPlayerKey(rawName);
    if (key.length === 0) {
      return INITIAL_ELO_RATING;
    }
    const existing = eloByPlayer.get(key);
    if (existing !== undefined) {
      return existing;
    }
    eloByPlayer.set(key, INITIAL_ELO_RATING);
    return INITIAL_ELO_RATING;
  };

  const pushEntry = (playerKey: string, entry: PlayerMatchHistoryEntry) => {
    const arr = historyByPlayer.get(playerKey);
    if (arr !== undefined) {
      arr.push(entry);
    } else {
      historyByPlayer.set(playerKey, [entry]);
    }
  };

  // 1. Parties libres BAR triees chronologiquement (strictement coherent avec computeCombinedAnnualLeaderboard)
  const quartetDayCounter = new Map<string, number>();
  const orderedCasual = [...casualGames].sort((a, b) => {
    const timeA = a.completedAt ?? a.createdAt ?? "";
    const timeB = b.completedAt ?? b.createdAt ?? "";
    return timeA.localeCompare(timeB);
  });

  for (const game of orderedCasual) {
    if (game.localOnly === true) {
      continue;
    }
    const keysA = [
      getPlayerKey(game.teamA[0]),
      getPlayerKey(game.teamA[1]),
    ];
    const keysB = [
      getPlayerKey(game.teamB[0]),
      getPlayerKey(game.teamB[1]),
    ];
    const allFour = new Set([...keysA, ...keysB].filter((k) => k.length > 0));

    const dealsMapped: PlayerMatchHistoryDeal[] = game.deals.map((d) => ({
      id: d.id,
      dealNumber: d.dealNumber,
      pointsTeamA: d.pointsTeamA,
      pointsTeamB: d.pointsTeamB,
      specialTag: d.specialTag,
    }));

    const eloA0 = getPlayerElo(game.teamA[0]);
    const eloA1 = getPlayerElo(game.teamA[1]);
    const eloB0 = getPlayerElo(game.teamB[0]);
    const eloB1 = getPlayerElo(game.teamB[1]);

    let countsElo = false;
    let playerDeltasA: [number, number] = [0, 0];
    let playerDeltasB: [number, number] = [0, 0];
    let winnerSide: "team_a" | "team_b" | null = game.winnerSide;

    if (game.status === "completed" && allFour.size === 4) {
      const reachesRankedThreshold = Math.max(game.scoreA, game.scoreB) >= 500;
      if (reachesRankedThreshold && winnerSide !== null) {
        const dayKey = (game.createdAt ?? "").slice(0, 10);
        const sortedPlayers = Array.from(allFour).sort().join("::");
        const quartetKey = `${dayKey}::${sortedPlayers}`;
        const repeatCount = (quartetDayCounter.get(quartetKey) ?? 0) + 1;
        quartetDayCounter.set(quartetKey, repeatCount);

        const res = computeEloMatchDeltas({
          teamAElo: (eloA0 + eloA1) / 2,
          teamBElo: (eloB0 + eloB1) / 2,
          teamAPlayers: [eloA0, eloA1],
          teamBPlayers: [eloB0, eloB1],
          teamAPlayerWins: [
            getPlayerWins(game.teamA[0]),
            getPlayerWins(game.teamA[1]),
          ],
          teamBPlayerWins: [
            getPlayerWins(game.teamB[0]),
            getPlayerWins(game.teamB[1]),
          ],
          leaderMaxWins: getLeaderMaxWins(),
          scoreA: game.scoreA,
          scoreB: game.scoreB,
          winnerSide,
          isTournament: false,
          isFinal: false,
          sameQuartetGameNumber: repeatCount,
        });
        countsElo = res.countsWinLoss;
        playerDeltasA = res.playerDeltasA;
        playerDeltasB = res.playerDeltasB;
      }
    }

    const sideSpecs: Array<{
      keys: string[];
      elosBefore: number[];
      side: "team_a" | "team_b";
      deltas: [number, number];
      won: boolean;
    }> = [
      {
        keys: keysA,
        elosBefore: [eloA0, eloA1],
        side: "team_a",
        deltas: playerDeltasA,
        won: winnerSide === "team_a",
      },
      {
        keys: keysB,
        elosBefore: [eloB0, eloB1],
        side: "team_b",
        deltas: playerDeltasB,
        won: winnerSide === "team_b",
      },
    ];

    for (const sp of sideSpecs) {
      for (let i = 0; i < sp.keys.length; i += 1) {
        const pk = sp.keys[i] ?? "";
        if (pk.length === 0) {
          continue;
        }
        const before = sp.elosBefore[i] ?? INITIAL_ELO_RATING;
        const playerDelta = sp.deltas[i] ?? 0;
        let after = before;
        if (countsElo) {
          after = Math.max(100, before + playerDelta);
          eloByPlayer.set(pk, after);
          if (sp.won) {
            winsByPlayer.set(pk, (winsByPlayer.get(pk) ?? 0) + 1);
          }
        }
        pushEntry(pk, {
          matchId: game.id,
          casualGameId: game.id,
          source: "casual",
          dateIso: game.completedAt ?? game.createdAt,
          locationLabel: game.locationLabel || "Au BAR",
          teamA: game.teamA,
          teamB: game.teamB,
          playerSide: sp.side,
          scoreA: game.scoreA,
          scoreB: game.scoreB,
          won: sp.won,
          countsElo,
          eloBefore: before,
          eloDelta: playerDelta,
          eloAfter: after,
          status: game.status,
          deals: dealsMapped,
          disputeStatus: game.disputeStatus ?? null,
          disputeBy: game.disputeBy ?? null,
          disputeReason: game.disputeReason ?? null,
          disputeDealNumber: game.disputeDealNumber ?? null,
        });
      }
    }
  }

  // 2. Matchs de tournois officiels (archives + actif, dedupliques et tries par phase)
  const allTournaments = collectRankedTournamentSnapshots(
    tournamentState,
    archivedSnapshots,
  );

  for (const tState of allTournaments) {
    const tourneyWinsByTeam = new Map<string, number>();
    const tourneyLossesByTeam = new Map<string, number>();

    for (const match of sortTournamentMatchesByPhase(tState.matches)) {
      if (
        (match.status !== "completed" && match.status !== "forfeit") ||
        match.winnerTeamId === null ||
        match.teamAId === null ||
        match.teamBId === null
      ) {
        continue;
      }
      const tA = findUnifiedTeam(tState.teams, match.teamAId);
      const tB = findUnifiedTeam(tState.teams, match.teamBId);
      if (tA === null || tB === null) {
        continue;
      }
      const pairA: [string, string] = [
        resolveEffectiveTournamentPlayerName(
          tA.player1Name,
          tA.player1LinkedAccount,
          playerAliases,
        ),
        resolveEffectiveTournamentPlayerName(
          tA.player2Name,
          tA.player2LinkedAccount,
          playerAliases,
        ),
      ];
      const pairB: [string, string] = [
        resolveEffectiveTournamentPlayerName(
          tB.player1Name,
          tB.player1LinkedAccount,
          playerAliases,
        ),
        resolveEffectiveTournamentPlayerName(
          tB.player2Name,
          tB.player2LinkedAccount,
          playerAliases,
        ),
      ];

      let winnerSide: "team_a" | "team_b" = "team_a";
      if (match.winnerTeamId === tB.id) {
        winnerSide = "team_b";
        tourneyWinsByTeam.set(tB.id, (tourneyWinsByTeam.get(tB.id) ?? 0) + 1);
        tourneyLossesByTeam.set(
          tA.id,
          (tourneyLossesByTeam.get(tA.id) ?? 0) + 1,
        );
      } else {
        tourneyWinsByTeam.set(tA.id, (tourneyWinsByTeam.get(tA.id) ?? 0) + 1);
        tourneyLossesByTeam.set(
          tB.id,
          (tourneyLossesByTeam.get(tB.id) ?? 0) + 1,
        );
      }

      const eloA0 = getPlayerElo(pairA[0]);
      const eloA1 = getPlayerElo(pairA[1]);
      const eloB0 = getPlayerElo(pairB[0]);
      const eloB1 = getPlayerElo(pairB[1]);

      const dealsMapped: PlayerMatchHistoryDeal[] = match.deals.map((d) => ({
        id: d.id,
        dealNumber: d.dealNumber,
        pointsTeamA: d.pointsTeamA,
        pointsTeamB: d.pointsTeamB,
        specialTag: d.specialAnnouncement ?? null,
      }));

      const keysA = [
        normalizeComparisonKey(pairA[0]),
        normalizeComparisonKey(pairA[1]),
      ];
      const keysB = [
        normalizeComparisonKey(pairB[0]),
        normalizeComparisonKey(pairB[1]),
      ];

      const sides: Array<{
        keys: string[];
        elosBefore: number[];
        side: "team_a" | "team_b";
        won: boolean;
      }> = [
        {
          keys: keysA,
          elosBefore: [eloA0, eloA1],
          side: "team_a",
          won: winnerSide === "team_a",
        },
        {
          keys: keysB,
          elosBefore: [eloB0, eloB1],
          side: "team_b",
          won: winnerSide === "team_b",
        },
      ];

      const tourneyLocationLabel = `${tState.tournament.title || "Tournoi Coinch'Eirb"} · ${formatTournamentPhaseLabel(match.phase)}`;

      for (const sp of sides) {
        for (let i = 0; i < sp.keys.length; i += 1) {
          const pk = sp.keys[i] ?? "";
          if (pk.length === 0) {
            continue;
          }
          const before = sp.elosBefore[i] ?? INITIAL_ELO_RATING;
          if (sp.won) {
            winsByPlayer.set(pk, (winsByPlayer.get(pk) ?? 0) + 1);
          }
          pushEntry(pk, {
            matchId: `${tState.tournament.id}-${match.id}`,
            casualGameId: null,
            source: "tournament",
            dateIso: tState.tournament.eventDateLabel || "Tournoi officiel",
            locationLabel: tourneyLocationLabel,
            teamA: pairA,
            teamB: pairB,
            playerSide: sp.side,
            scoreA: match.scoreTeamA,
            scoreB: match.scoreTeamB,
            won: sp.won,
            countsElo: false,
            eloBefore: before,
            eloDelta: 0,
            eloAfter: before,
            status: match.status,
            deals: dealsMapped,
            disputeStatus: null,
            disputeBy: null,
            disputeReason: null,
            disputeDealNumber: null,
          });
        }
      }
    }

    // Resume unique du palier final non cumulatif pour ce tournoi
    const stagesByTeam = resolveTournamentTeamStages({
      teams: tState.teams,
      matches: tState.matches,
      tournamentStatus: tState.tournament.status,
    });
    const tTitle = tState.tournament.title || "Tournoi Coinch'Eirb";
    for (const [teamId, stage] of stagesByTeam.entries()) {
      const teamObj = findUnifiedTeam(tState.teams, teamId);
      if (teamObj === null) {
        continue;
      }
      const pair: [string, string] = [
        resolveEffectiveTournamentPlayerName(
          teamObj.player1Name,
          teamObj.player1LinkedAccount,
          playerAliases,
        ),
        resolveEffectiveTournamentPlayerName(
          teamObj.player2Name,
          teamObj.player2LinkedAccount,
          playerAliases,
        ),
      ];
      const stageDelta = ELO_TOURNAMENT_STAGE_DELTAS[stage];
      const stageLabel = ELO_TOURNAMENT_STAGE_LABELS[stage];
      const tWins = tourneyWinsByTeam.get(teamId) ?? 0;
      const tLosses = tourneyLossesByTeam.get(teamId) ?? 0;

      for (const pName of pair) {
        const pk = normalizeComparisonKey(pName);
        if (pk.length === 0) {
          continue;
        }
        const before = getPlayerElo(pName);
        const after = Math.max(100, before + stageDelta);
        eloByPlayer.set(pk, after);
        pushEntry(pk, {
          matchId: `${tState.tournament.id}-stage-${teamId}`,
          casualGameId: null,
          source: "tournament",
          dateIso: tState.tournament.eventDateLabel || "Tournoi officiel",
          locationLabel: `${tTitle} · Palier : ${stageLabel}`,
          teamA: pair,
          teamB: ["", ""],
          playerSide: "team_a",
          scoreA: tWins,
          scoreB: tLosses,
          won: stageDelta > 0,
          countsElo: true,
          eloBefore: before,
          eloDelta: stageDelta,
          eloAfter: after,
          status: "completed",
          tournamentStageLabel: stageLabel,
          deals: [],
          disputeStatus: null,
          disputeBy: null,
          disputeReason: null,
          disputeDealNumber: null,
        });
      }
    }
  }

  // Inverse pour afficher les matchs les plus recents en premier
  for (const [key, list] of historyByPlayer.entries()) {
    historyByPlayer.set(key, [...list].reverse());
  }

  return historyByPlayer;
}

/**
 * Construit l'historique complet match par match de chaque DUO (Elo Duo 100% independant).
 */
export function computeDuoMatchHistoryMap(
  casualGames: readonly CasualGameRecord[],
  tournamentState: UnifiedTournamentState,
  archivedSnapshots?: readonly UnifiedTournamentState[],
  playerAliases?: Readonly<Record<string, string>>,
): Map<string, DuoMatchHistoryEntry[]> {
  const historyByDuo = new Map<string, DuoMatchHistoryEntry[]>();
  const eloByDuo = new Map<string, number>();

  const getDuoElo = (teamKey: string): number => {
    const existing = eloByDuo.get(teamKey);
    if (existing !== undefined) {
      return existing;
    }
    eloByDuo.set(teamKey, INITIAL_ELO_RATING);
    return INITIAL_ELO_RATING;
  };

  const pushDuoEntry = (teamKey: string, entry: DuoMatchHistoryEntry) => {
    const arr = historyByDuo.get(teamKey);
    if (arr !== undefined) {
      arr.push(entry);
    } else {
      historyByDuo.set(teamKey, [entry]);
    }
  };

  const orderedCasual = [...casualGames].sort((a, b) => {
    const timeA = a.completedAt ?? a.createdAt ?? "";
    const timeB = b.completedAt ?? b.createdAt ?? "";
    return timeA.localeCompare(timeB);
  });

  for (const game of orderedCasual) {
    if (game.localOnly === true) {
      continue;
    }
    const keyA = makeCanonicalPairKey(
      game.teamA[0],
      game.teamA[1],
      playerAliases,
    ).key;
    const keyB = makeCanonicalPairKey(
      game.teamB[0],
      game.teamB[1],
      playerAliases,
    ).key;
    const eloA = getDuoElo(keyA);
    const eloB = getDuoElo(keyB);

    let countsElo = false;
    let deltaA = 0;
    let deltaB = 0;
    const winnerSide = game.winnerSide;

    if (
      game.status === "completed" &&
      Math.max(game.scoreA, game.scoreB) >= 500 &&
      winnerSide !== null
    ) {
      const res = computeEloMatchDeltas({
        teamAElo: eloA,
        teamBElo: eloB,
        scoreA: game.scoreA,
        scoreB: game.scoreB,
        winnerSide,
        isTournament: false,
        isFinal: false,
      });
      countsElo = res.countsWinLoss;
      deltaA = res.deltaA;
      deltaB = res.deltaB;
    }

    let afterA = eloA;
    let afterB = eloB;
    if (countsElo) {
      afterA = Math.max(100, eloA + deltaA);
      afterB = Math.max(100, eloB + deltaB);
      eloByDuo.set(keyA, afterA);
      eloByDuo.set(keyB, afterB);
    }

    const dealsMapped: PlayerMatchHistoryDeal[] = game.deals.map((d) => ({
      id: d.id,
      dealNumber: d.dealNumber,
      pointsTeamA: d.pointsTeamA,
      pointsTeamB: d.pointsTeamB,
      specialTag: d.specialTag,
    }));

    pushDuoEntry(keyA, {
      matchId: game.id,
      casualGameId: game.id,
      source: "casual",
      dateIso: game.completedAt ?? game.createdAt,
      locationLabel: game.locationLabel || "Au BAR",
      teamA: game.teamA,
      teamB: game.teamB,
      duoSide: "team_a",
      scoreA: game.scoreA,
      scoreB: game.scoreB,
      won: winnerSide === "team_a",
      countsElo,
      duoEloBefore: eloA,
      duoEloDelta: deltaA,
      duoEloAfter: afterA,
      status: game.status,
      deals: dealsMapped,
      disputeStatus: game.disputeStatus ?? null,
      disputeBy: game.disputeBy ?? null,
      disputeReason: game.disputeReason ?? null,
      disputeDealNumber: game.disputeDealNumber ?? null,
    });

    pushDuoEntry(keyB, {
      matchId: game.id,
      casualGameId: game.id,
      source: "casual",
      dateIso: game.completedAt ?? game.createdAt,
      locationLabel: game.locationLabel || "Au BAR",
      teamA: game.teamA,
      teamB: game.teamB,
      duoSide: "team_b",
      scoreA: game.scoreA,
      scoreB: game.scoreB,
      won: winnerSide === "team_b",
      countsElo,
      duoEloBefore: eloB,
      duoEloDelta: deltaB,
      duoEloAfter: afterB,
      status: game.status,
      deals: dealsMapped,
      disputeStatus: game.disputeStatus ?? null,
      disputeBy: game.disputeBy ?? null,
      disputeReason: game.disputeReason ?? null,
      disputeDealNumber: game.disputeDealNumber ?? null,
    });
  }

  const allTournaments = collectRankedTournamentSnapshots(
    tournamentState,
    archivedSnapshots,
  );

  for (const tState of allTournaments) {
    const tourneyWinsByTeam = new Map<string, number>();
    const tourneyLossesByTeam = new Map<string, number>();

    for (const match of sortTournamentMatchesByPhase(tState.matches)) {
      if (
        (match.status !== "completed" && match.status !== "forfeit") ||
        match.winnerTeamId === null ||
        match.teamAId === null ||
        match.teamBId === null
      ) {
        continue;
      }
      const tA = findUnifiedTeam(tState.teams, match.teamAId);
      const tB = findUnifiedTeam(tState.teams, match.teamBId);
      if (tA === null || tB === null) {
        continue;
      }
      const pairA: [string, string] = [
        resolveEffectiveTournamentPlayerName(
          tA.player1Name,
          tA.player1LinkedAccount,
          playerAliases,
        ),
        resolveEffectiveTournamentPlayerName(
          tA.player2Name,
          tA.player2LinkedAccount,
          playerAliases,
        ),
      ];
      const pairB: [string, string] = [
        resolveEffectiveTournamentPlayerName(
          tB.player1Name,
          tB.player1LinkedAccount,
          playerAliases,
        ),
        resolveEffectiveTournamentPlayerName(
          tB.player2Name,
          tB.player2LinkedAccount,
          playerAliases,
        ),
      ];
      const keyA = makeCanonicalPairKey(pairA[0], pairA[1], playerAliases).key;
      const keyB = makeCanonicalPairKey(pairB[0], pairB[1], playerAliases).key;
      const eloA = getDuoElo(keyA);
      const eloB = getDuoElo(keyB);

      let winnerSide: "team_a" | "team_b" = "team_a";
      if (match.winnerTeamId === tB.id) {
        winnerSide = "team_b";
        tourneyWinsByTeam.set(tB.id, (tourneyWinsByTeam.get(tB.id) ?? 0) + 1);
        tourneyLossesByTeam.set(
          tA.id,
          (tourneyLossesByTeam.get(tA.id) ?? 0) + 1,
        );
      } else {
        tourneyWinsByTeam.set(tA.id, (tourneyWinsByTeam.get(tA.id) ?? 0) + 1);
        tourneyLossesByTeam.set(
          tB.id,
          (tourneyLossesByTeam.get(tB.id) ?? 0) + 1,
        );
      }

      const dealsMapped: PlayerMatchHistoryDeal[] = match.deals.map((d) => ({
        id: d.id,
        dealNumber: d.dealNumber,
        pointsTeamA: d.pointsTeamA,
        pointsTeamB: d.pointsTeamB,
        specialTag: d.specialAnnouncement ?? null,
      }));

      const tourneyLocationLabel = `${tState.tournament.title || "Tournoi Coinch'Eirb"} · ${formatTournamentPhaseLabel(match.phase)}`;

      pushDuoEntry(keyA, {
        matchId: `${tState.tournament.id}-${match.id}`,
        casualGameId: null,
        source: "tournament",
        dateIso: tState.tournament.eventDateLabel || "Tournoi officiel",
        locationLabel: tourneyLocationLabel,
        teamA: pairA,
        teamB: pairB,
        duoSide: "team_a",
        scoreA: match.scoreTeamA,
        scoreB: match.scoreTeamB,
        won: winnerSide === "team_a",
        countsElo: false,
        duoEloBefore: eloA,
        duoEloDelta: 0,
        duoEloAfter: eloA,
        status: match.status,
        deals: dealsMapped,
        disputeStatus: null,
        disputeBy: null,
        disputeReason: null,
        disputeDealNumber: null,
      });

      pushDuoEntry(keyB, {
        matchId: `${tState.tournament.id}-${match.id}`,
        casualGameId: null,
        source: "tournament",
        dateIso: tState.tournament.eventDateLabel || "Tournoi officiel",
        locationLabel: tourneyLocationLabel,
        teamA: pairA,
        teamB: pairB,
        duoSide: "team_b",
        scoreA: match.scoreTeamA,
        scoreB: match.scoreTeamB,
        won: winnerSide === "team_b",
        countsElo: false,
        duoEloBefore: eloB,
        duoEloDelta: 0,
        duoEloAfter: eloB,
        status: match.status,
        deals: dealsMapped,
        disputeStatus: null,
        disputeBy: null,
        disputeReason: null,
        disputeDealNumber: null,
      });
    }

    // Resume unique du palier final non cumulatif pour ce duo
    const stagesByTeam = resolveTournamentTeamStages({
      teams: tState.teams,
      matches: tState.matches,
      tournamentStatus: tState.tournament.status,
    });
    const tTitle = tState.tournament.title || "Tournoi Coinch'Eirb";
    for (const [teamId, stage] of stagesByTeam.entries()) {
      const teamObj = findUnifiedTeam(tState.teams, teamId);
      if (teamObj === null) {
        continue;
      }
      const pair: [string, string] = [
        resolveEffectiveTournamentPlayerName(
          teamObj.player1Name,
          teamObj.player1LinkedAccount,
          playerAliases,
        ),
        resolveEffectiveTournamentPlayerName(
          teamObj.player2Name,
          teamObj.player2LinkedAccount,
          playerAliases,
        ),
      ];
      const duoKey = makeCanonicalPairKey(pair[0], pair[1], playerAliases).key;
      const stageDelta = ELO_TOURNAMENT_STAGE_DELTAS[stage];
      const stageLabel = ELO_TOURNAMENT_STAGE_LABELS[stage];
      const before = getDuoElo(duoKey);
      const after = Math.max(100, before + stageDelta);
      eloByDuo.set(duoKey, after);
      pushDuoEntry(duoKey, {
        matchId: `${tState.tournament.id}-stage-${teamId}`,
        casualGameId: null,
        source: "tournament",
        dateIso: tState.tournament.eventDateLabel || "Tournoi officiel",
        locationLabel: `${tTitle} · Palier : ${stageLabel}`,
        teamA: pair,
        teamB: ["", ""],
        duoSide: "team_a",
        scoreA: tourneyWinsByTeam.get(teamId) ?? 0,
        scoreB: tourneyLossesByTeam.get(teamId) ?? 0,
        won: stageDelta > 0,
        countsElo: true,
        duoEloBefore: before,
        duoEloDelta: stageDelta,
        duoEloAfter: after,
        status: "completed",
        tournamentStageLabel: stageLabel,
        deals: [],
        disputeStatus: null,
        disputeBy: null,
        disputeReason: null,
        disputeDealNumber: null,
      });
    }
  }

  for (const [key, list] of historyByDuo.entries()) {
    historyByDuo.set(key, [...list].reverse());
  }

  return historyByDuo;
}

/**
 * Permet de CONNAITRE LA PERSONNE AVEC QUI ON JOUE :
 * Calcule la fiche complete d'un partenaire (son profil ENSEIRB, son style de jeu,
 * votre alchimie en duo et votre face-a-face).
 */
export function computePartnerCompatibilityProfile(params: {
  partnerName: string;
  myName?: string | null;
  casualGames: readonly CasualGameRecord[];
  tournamentState: UnifiedTournamentState;
  directoryEntries?: readonly SchoolPlayerDirectoryEntry[];
}): PartnerCompatibilityProfile | null {
  const cleanPartner = sanitizePlainName(params.partnerName);
  const partnerKey = normalizeComparisonKey(cleanPartner);
  if (partnerKey.length < 2) {
    return null;
  }

  const myKey = normalizeComparisonKey(sanitizePlainName(params.myName ?? ""));
  const dir = params.directoryEntries ?? readPlayerDirectory();
  const dirEntry = dir.find((d) => d.normalizedKey === partnerKey);

  const individualList = computeCombinedAnnualLeaderboard(
    params.casualGames,
    params.tournamentState,
    dir,
  );
  const standing = individualList.find((p) => p.playerKey === partnerKey);

  let gamesTogether = 0;
  let winsTogether = 0;
  let lossesTogether = 0;
  let netPointsTogether = 0;
  let capotsTogether = 0;
  let generalesTogether = 0;

  let gamesAgainst = 0;
  let myWinsAgainst = 0;
  let myLossesAgainst = 0;

  if (myKey.length >= 2 && myKey !== partnerKey) {
    const inspectMatch = (
      sideA: [string, string],
      sideB: [string, string],
      scoreA: number,
      scoreB: number,
      winnerSide: "team_a" | "team_b",
      capotsA: number,
      capotsB: number,
      generalesA: number,
      generalesB: number,
    ) => {
      const keysA = [
        normalizeComparisonKey(sideA[0]),
        normalizeComparisonKey(sideA[1]),
      ];
      const keysB = [
        normalizeComparisonKey(sideB[0]),
        normalizeComparisonKey(sideB[1]),
      ];

      const meInA = keysA.includes(myKey);
      const meInB = keysB.includes(myKey);
      const partnerInA = keysA.includes(partnerKey);
      const partnerInB = keysB.includes(partnerKey);

      if (meInA && partnerInA) {
        gamesTogether += 1;
        netPointsTogether += scoreA - scoreB;
        capotsTogether += capotsA;
        generalesTogether += generalesA;
        if (winnerSide === "team_a") {
          winsTogether += 1;
        } else {
          lossesTogether += 1;
        }
      } else if (meInB && partnerInB) {
        gamesTogether += 1;
        netPointsTogether += scoreB - scoreA;
        capotsTogether += capotsB;
        generalesTogether += generalesB;
        if (winnerSide === "team_b") {
          winsTogether += 1;
        } else {
          lossesTogether += 1;
        }
      } else if (meInA && partnerInB) {
        gamesAgainst += 1;
        if (winnerSide === "team_a") {
          myWinsAgainst += 1;
        } else {
          myLossesAgainst += 1;
        }
      } else if (meInB && partnerInA) {
        gamesAgainst += 1;
        if (winnerSide === "team_b") {
          myWinsAgainst += 1;
        } else {
          myLossesAgainst += 1;
        }
      }
    };

    for (const g of params.casualGames) {
      if (g.localOnly === true || g.status !== "completed" || g.winnerSide === null) {
        continue;
      }
      let cA = 0;
      let cB = 0;
      let genA = 0;
      let genB = 0;
      for (const d of g.deals) {
        if (d.specialTag === "capot") {
          if (d.pointsTeamA >= d.pointsTeamB) {
            cA += 1;
          } else {
            cB += 1;
          }
        } else if (d.specialTag === "generale") {
          if (d.pointsTeamA >= d.pointsTeamB) {
            genA += 1;
          } else {
            genB += 1;
          }
        }
      }
      inspectMatch(
        g.teamA,
        g.teamB,
        g.scoreA,
        g.scoreB,
        g.winnerSide,
        cA,
        cB,
        genA,
        genB,
      );
    }

    if (!isUploadedNonRankedExcelTournament(params.tournamentState)) {
      for (const m of params.tournamentState.matches) {
        if (
          (m.status !== "completed" && m.status !== "forfeit") ||
          m.winnerTeamId === null
        ) {
          continue;
        }
        const tA = findUnifiedTeam(params.tournamentState.teams, m.teamAId);
        const tB = findUnifiedTeam(params.tournamentState.teams, m.teamBId);
        if (tA === null || tB === null) {
          continue;
        }
        let winSide: "team_a" | "team_b" = "team_a";
        if (m.winnerTeamId === tB.id) {
          winSide = "team_b";
        }
        let cA = 0;
        let cB = 0;
        let genA = 0;
        let genB = 0;
        for (const d of m.deals) {
          if (d.specialAnnouncement === "capot" && d.announcementOutcome === "passed") {
            if (d.pointsTeamA >= d.pointsTeamB) {
              cA += 1;
            } else {
              cB += 1;
            }
          } else if (
            d.specialAnnouncement === "generale" &&
            d.announcementOutcome === "passed"
          ) {
            if (d.pointsTeamA >= d.pointsTeamB) {
              genA += 1;
            } else {
              genB += 1;
            }
          }
        }
        inspectMatch(
          [
            resolveEffectiveTournamentPlayerName(tA.player1Name, tA.player1LinkedAccount),
            resolveEffectiveTournamentPlayerName(tA.player2Name, tA.player2LinkedAccount),
          ],
          [
            resolveEffectiveTournamentPlayerName(tB.player1Name, tB.player1LinkedAccount),
            resolveEffectiveTournamentPlayerName(tB.player2Name, tB.player2LinkedAccount),
          ],
          m.scoreTeamA,
          m.scoreTeamB,
          winSide,
          cA,
          cB,
          genA,
          genB,
        );
      }
    }
  }

  let winRateTogetherPercent = 0;
  if (gamesTogether > 0) {
    winRateTogetherPercent = Math.round((winsTogether * 100) / gamesTogether);
  }

  let chemistryLabel = "Nouveau duo à former";
  let chemistryTone: "pass" | "amber" | "terracotta" | "neutral" = "neutral";

  if (gamesTogether >= 2 && winRateTogetherPercent >= 75) {
    chemistryLabel = `Duo Dominant (${winRateTogetherPercent}% de victoires)`;
    chemistryTone = "pass";
  } else if (gamesTogether >= 1 && winRateTogetherPercent >= 50) {
    chemistryLabel = `Alchimie Positive (${winsTogether}V–${lossesTogether}D ensemble)`;
    chemistryTone = "amber";
  } else if (gamesTogether >= 1) {
    chemistryLabel = `Duo en rodage (${winsTogether}V–${lossesTogether}D ensemble)`;
    chemistryTone = "terracotta";
  }

  let overallGames = 0;
  let overallWins = 0;
  let overallLosses = 0;
  let overallWinRate = 0;
  let overallNet = 0;
  let overallCapots = 0;
  let overallGenerales = 0;

  if (standing !== undefined) {
    overallGames = standing.gamesPlayed;
    overallWins = standing.gamesWon;
    overallLosses = standing.gamesLost;
    overallWinRate = standing.winRatePercent;
    overallNet = standing.netBalance;
    overallCapots = standing.capotsCount;
    overallGenerales = standing.generalesCount;
  }

  return {
    playerKey: partnerKey,
    displayName: dirEntry?.name ?? standing?.displayName ?? cleanPartner,
    isKnownInDirectory: dirEntry !== undefined || standing !== undefined,
    department: dirEntry?.department ?? standing?.department ?? "ENSEIRB",
    promoYear: dirEntry?.promoYear ?? standing?.promoYear ?? "2A",
    playStyle: dirEntry?.playStyle ?? standing?.playStyle ?? "Joueur ENSEIRB",
    favoriteAnnouncement: dirEntry?.favoriteAnnouncement ?? "Coinche ×2",
    addedByPseudo: dirEntry?.addedByPseudo ?? standing?.addedByPseudo ?? null,
    overallGames,
    overallWins,
    overallLosses,
    overallWinRatePercent: overallWinRate,
    overallNetBalance: overallNet,
    overallCapots,
    overallGenerales,
    gamesTogether,
    winsTogether,
    lossesTogether,
    winRateTogetherPercent,
    netPointsTogether,
    capotsTogether,
    generalesTogether,
    chemistryLabel,
    chemistryTone,
    gamesAgainst,
    myWinsAgainst,
    myLossesAgainst,
  };
}
