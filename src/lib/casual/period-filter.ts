import type {
  CasualGameRecord,
  SchoolPlayerDirectoryEntry,
} from "@/lib/casual/casual-store";
import type { AdminPlayerAdjustmentRecord } from "@/lib/casual/season-persistence";
import type { UnifiedTournamentState } from "@/lib/tournament/live-store-types";

export type RankingPeriodId = "all_time" | "year_2027" | "year_2026" | "month";

export interface FilteredSeasonData {
  casualGames: CasualGameRecord[];
  activeTournament: UnifiedTournamentState;
  archivedSnapshots: UnifiedTournamentState[];
  directory: SchoolPlayerDirectoryEntry[];
  adjustments: AdminPlayerAdjustmentRecord[];
}

const FRENCH_MONTH_LABELS: readonly string[] = [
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

const FRENCH_MONTH_SHORT_LABELS: readonly string[] = [
  "Janv.",
  "Févr.",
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

function parseIsoOrDateString(raw: string | null | undefined): Date | null {
  if (raw === null || raw === undefined) {
    return null;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return null;
  }
  // YYYY-MM-DD parse en midi local pr eviter tout decalage UTC
  const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (dateOnlyMatch !== null) {
    const year = Number(dateOnlyMatch[1]);
    const month = Number(dateOnlyMatch[2]);
    const day = Number(dateOnlyMatch[3]);
    if (
      Number.isFinite(year) &&
      Number.isFinite(month) &&
      Number.isFinite(day) &&
      month >= 1 &&
      month <= 12 &&
      day >= 1 &&
      day <= 31
    ) {
      return new Date(year, month - 1, day, 12, 0, 0);
    }
  }
  const ms = Date.parse(trimmed);
  if (Number.isNaN(ms)) {
    return null;
  }
  return new Date(ms);
}

export function extractCasualGameDate(game: CasualGameRecord): Date | null {
  const completed = parseIsoOrDateString(game.completedAt);
  if (completed !== null) {
    return completed;
  }
  return parseIsoOrDateString(game.createdAt);
}

export function extractTournamentDate(
  tState: UnifiedTournamentState,
): Date | null {
  const byEvent = parseIsoOrDateString(tState.tournament.eventDate);
  if (byEvent !== null) {
    return byEvent;
  }
  return parseIsoOrDateString(tState.updatedAt);
}

export function formatYearMonthKey(date: Date): string {
  const y = String(date.getFullYear());
  const m = String(date.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

export function formatFrenchMonthYear(ymKey: string): string {
  const parts = ymKey.split("-");
  const year = parts[0] ?? "";
  const monthNum = Number(parts[1] ?? "1");
  if (!Number.isFinite(monthNum) || monthNum < 1 || monthNum > 12) {
    return ymKey;
  }
  const label = FRENCH_MONTH_LABELS[monthNum - 1] ?? ymKey;
  return `${label} ${year}`.trim();
}

export function formatFrenchMonthShort(ymKey: string): string {
  const parts = ymKey.split("-");
  const monthNum = Number(parts[1] ?? "1");
  if (!Number.isFinite(monthNum) || monthNum < 1 || monthNum > 12) {
    return ymKey;
  }
  return FRENCH_MONTH_SHORT_LABELS[monthNum - 1] ?? ymKey;
}

export function matchesRankingPeriod(
  date: Date | null,
  period: RankingPeriodId,
  monthKey?: string,
): boolean {
  if (period === "all_time") {
    return true;
  }
  if (date === null) {
    return false;
  }
  if (period === "year_2026") {
    return date.getFullYear() === 2026;
  }
  if (period === "year_2027") {
    return date.getFullYear() === 2027;
  }
  if (monthKey === undefined || monthKey.length === 0) {
    return false;
  }
  return formatYearMonthKey(date) === monthKey;
}

export function listAvailableMonthKeys(params: {
  casualGames: readonly CasualGameRecord[];
  activeTournament: UnifiedTournamentState;
  archivedSnapshots: readonly UnifiedTournamentState[];
  now?: Date;
}): string[] {
  const set = new Set<string>();
  const refNow = params.now ?? new Date();
  set.add(formatYearMonthKey(refNow));

  for (const game of params.casualGames) {
    const dt = extractCasualGameDate(game);
    if (dt !== null) {
      set.add(formatYearMonthKey(dt));
    }
  }

  for (const snap of params.archivedSnapshots) {
    if (snap.matches.length === 0) {
      continue;
    }
    const dt = extractTournamentDate(snap);
    if (dt !== null) {
      set.add(formatYearMonthKey(dt));
    }
  }

  if (params.activeTournament.matches.length > 0) {
    const dt = extractTournamentDate(params.activeTournament);
    if (dt !== null) {
      set.add(formatYearMonthKey(dt));
    }
  }

  return Array.from(set).sort((a, b) => b.localeCompare(a));
}

function normalizeSimpleKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function buildKnownPlayersResetDirectory(params: {
  casualGames: readonly CasualGameRecord[];
  activeTournament: UnifiedTournamentState;
  archivedSnapshots: readonly UnifiedTournamentState[];
  directory: readonly SchoolPlayerDirectoryEntry[];
  resolveName?: (raw: string) => string;
}): SchoolPlayerDirectoryEntry[] {
  const byKey = new Map<string, SchoolPlayerDirectoryEntry>();
  const resolveFn = params.resolveName;

  const pushName = (rawName: string) => {
    let clean = rawName.trim();
    if (resolveFn !== undefined) {
      clean = resolveFn(rawName).trim();
    }
    if (clean.length === 0) {
      return;
    }
    const key = normalizeSimpleKey(clean);
    if (key.length === 0 || byKey.has(key)) {
      return;
    }
    byKey.set(key, {
      id: `reset-dir-${key.replace(/\s+/g, "-")}`,
      name: clean,
      normalizedKey: key,
      department: "ENSEIRB",
      promoYear: "2A",
      playStyle: "Joueur du BAR",
      favoriteAnnouncement: "100",
      addedByPseudo: null,
      createdAt: "2027-01-01T00:00:00.000Z",
    });
  };

  for (const entry of params.directory) {
    let clean = entry.name.trim();
    if (resolveFn !== undefined) {
      clean = resolveFn(entry.name).trim();
    }
    const key = normalizeSimpleKey(clean);
    if (key.length > 0 && !byKey.has(key)) {
      byKey.set(key, {
        ...entry,
        name: clean,
        normalizedKey: key,
      });
    }
  }

  for (const game of params.casualGames) {
    if (game.localOnly === true) {
      continue;
    }
    pushName(game.teamA[0]);
    pushName(game.teamA[1]);
    pushName(game.teamB[0]);
    pushName(game.teamB[1]);
  }

  for (const snap of params.archivedSnapshots) {
    for (const team of snap.teams) {
      if (team.player1Name.trim().length > 0) {
        let p1 = team.player1Name;
        if (team.player1LinkedAccount !== null && team.player1LinkedAccount.trim().length > 0) {
          p1 = team.player1LinkedAccount;
        }
        pushName(p1);
      }
      if (team.player2Name.trim().length > 0) {
        let p2 = team.player2Name;
        if (team.player2LinkedAccount !== null && team.player2LinkedAccount.trim().length > 0) {
          p2 = team.player2LinkedAccount;
        }
        pushName(p2);
      }
    }
  }

  for (const team of params.activeTournament.teams) {
    if (team.player1Name.trim().length > 0) {
      pushName(team.player1Name);
    }
    if (team.player2Name.trim().length > 0) {
      pushName(team.player2Name);
    }
  }

  return Array.from(byKey.values());
}

export function filterSeasonDataByPeriod(params: {
  casualGames: readonly CasualGameRecord[];
  activeTournament: UnifiedTournamentState;
  archivedSnapshots: readonly UnifiedTournamentState[];
  directory: readonly SchoolPlayerDirectoryEntry[];
  adjustments: readonly AdminPlayerAdjustmentRecord[];
  period: RankingPeriodId;
  monthKey?: string;
  resetDirectoryForCurrentYear?: boolean;
  resolveName?: (raw: string) => string;
}): FilteredSeasonData {
  if (params.period === "all_time") {
    return {
      casualGames: [...params.casualGames],
      activeTournament: params.activeTournament,
      archivedSnapshots: [...params.archivedSnapshots],
      directory: [...params.directory],
      adjustments: [...params.adjustments],
    };
  }

  const filteredGames = params.casualGames.filter((g) => {
    const dt = extractCasualGameDate(g);
    return matchesRankingPeriod(dt, params.period, params.monthKey);
  });

  const filteredArchives = params.archivedSnapshots.filter((snap) => {
    const dt = extractTournamentDate(snap);
    return matchesRankingPeriod(dt, params.period, params.monthKey);
  });

  let filteredActiveTournament: UnifiedTournamentState = {
    ...params.activeTournament,
    teams: [],
    pools: [],
    matches: [],
  };
  if (
    params.activeTournament.teams.length > 0 &&
    params.activeTournament.matches.length > 0
  ) {
    const dt = extractTournamentDate(params.activeTournament);
    if (matchesRankingPeriod(dt, params.period, params.monthKey)) {
      filteredActiveTournament = params.activeTournament;
    }
  }

  const filteredAdjustments = params.adjustments.filter((adj) => {
    const dt = parseIsoOrDateString(adj.updatedAt);
    return matchesRankingPeriod(dt, params.period, params.monthKey);
  });

  let nextDirectory: SchoolPlayerDirectoryEntry[] = [];
  if (params.period === "year_2027" && params.resetDirectoryForCurrentYear === true) {
    nextDirectory = buildKnownPlayersResetDirectory({
      casualGames: params.casualGames,
      activeTournament: params.activeTournament,
      archivedSnapshots: params.archivedSnapshots,
      directory: params.directory,
      resolveName: params.resolveName,
    });
  }

  return {
    casualGames: filteredGames,
    activeTournament: filteredActiveTournament,
    archivedSnapshots: filteredArchives,
    directory: nextDirectory,
    adjustments: filteredAdjustments,
  };
}

export function getPeriodLabel(
  period: RankingPeriodId,
  monthKey?: string,
): string {
  if (period === "all_time") {
    return "Toute la vie · Tout cumulé";
  }
  if (period === "year_2027") {
    return "Année 2027 (remise à 1000)";
  }
  if (period === "year_2026") {
    return "Archive 2026 (clôturée)";
  }
  if (monthKey !== undefined && monthKey.length > 0) {
    return formatFrenchMonthYear(monthKey);
  }
  return "Au mois";
}
