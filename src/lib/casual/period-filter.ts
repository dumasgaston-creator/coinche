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

export function filterSeasonDataByPeriod(params: {
  casualGames: readonly CasualGameRecord[];
  activeTournament: UnifiedTournamentState;
  archivedSnapshots: readonly UnifiedTournamentState[];
  directory: readonly SchoolPlayerDirectoryEntry[];
  adjustments: readonly AdminPlayerAdjustmentRecord[];
  period: RankingPeriodId;
  monthKey?: string;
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

  return {
    casualGames: filteredGames,
    activeTournament: filteredActiveTournament,
    archivedSnapshots: filteredArchives,
    directory: [],
    adjustments: filteredAdjustments,
  };
}

export function getPeriodLabel(
  period: RankingPeriodId,
  monthKey?: string,
): string {
  if (period === "all_time") {
    return "Général · Tout cumulé";
  }
  if (period === "year_2027") {
    return "Année 2027";
  }
  if (period === "year_2026") {
    return "Année 2026";
  }
  if (monthKey !== undefined && monthKey.length > 0) {
    return formatFrenchMonthYear(monthKey);
  }
  return "Mensuel";
}
