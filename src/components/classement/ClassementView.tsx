"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { prefersReducedMotion } from "@/components/live/gsap-plugins";
import { useClubAccount } from "@/lib/auth/use-club-account";
import { MiniBadgesRow } from "@/components/badges/MiniBadgesRow";
import {
  resolveEquippedBadgesForPlayer,
  useAllEquippedBadgesMap,
} from "@/lib/badges/badges-storage";
import { normalizeComparisonKey } from "@/lib/security/sanitize";
import {
  buildClassementDataset,
  type ClassementFullDataset,
  type KnockoutMatchView,
  type TeamBinomeMeta,
} from "@/components/classement/tournament-data";
import {
  DUO_PLACEMENT_MIN_GAMES,
  INITIAL_ELO_RATING,
  PLACEMENT_MIN_GAMES,
  claimGuestProfileForConnectedAccount,
  computeCombinedAnnualLeaderboard,
  computeDuoMatchHistoryMap,
  computeEnseirbTeamLeaderboard,
  computePlayerMatchHistoryMap,
  reportCasualGameDisputeInStore,
  type PlayerAnnualStandingLive,
  type PlayerMatchHistoryDeal,
} from "@/lib/casual/casual-store";
import {
  filterSeasonDataByPeriod,
  formatFrenchMonthYear,
  getPeriodLabel,
  listAvailableMonthKeys,
  type RankingPeriodId,
} from "@/lib/casual/period-filter";
import {
  findFuzzyMergeCandidates,
  resolveCanonicalPlayerName,
  type FuzzyMergeInputCandidate,
} from "@/lib/casual/player-aliases";
import {
  refreshCasualSyncNow,
  useCasualGamesStore,
} from "@/lib/casual/use-casual-store";
import {
  deriveTournamentViews,
  findUnifiedTeam,
  formatPlayersPrimaryName,
  type DerivedTournamentSummary,
  type UnifiedTournamentState,
} from "@/lib/tournament/live-store";
import { isUploadedNonRankedExcelTournament } from "@/lib/tournament/excel-test-tournament";
import { useTournamentStore } from "@/lib/tournament/use-tournament-store";
import {
  AlertTriangleIcon,
  ArrowRightIcon,
  CheckIcon,
  ClubSuitIcon,
  SpadeSuitIcon,
  SparklesIcon,
  TableCardsIcon,
  TrophyIcon,
  UsersIcon,
} from "@/components/icons/Icons";

const CL_DISPUTE_REASONS: readonly string[] = [
  "Triche / Score trafiqué",
  "Erreur de points sur cette donne",
  "Je n'ai pas joué cette partie",
  "Alliance entre joueurs",
];

function formatCompactMatchDate(rawIso: string): string {
  if (rawIso.length < 10 || !rawIso.includes("T")) {
    return rawIso;
  }
  try {
    const d = new Date(rawIso);
    const dd = String(d.getDate()).padStart(2, "0");
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const hh = String(d.getHours()).padStart(2, "0");
    const min = String(d.getMinutes()).padStart(2, "0");
    return `${dd}/${mm} · ${hh}h${min}`;
  } catch {
    return rawIso;
  }
}

function formatDealTagShort(tag: string | null): string | null {
  if (tag === "capot") {
    return "Capot";
  }
  if (tag === "generale") {
    return "Générale";
  }
  if (tag === "coinche") {
    return "Coinche";
  }
  if (tag === "surcoinche") {
    return "Surcoinche";
  }
  if (tag === "belote") {
    return "Belote +20";
  }
  if (tag === "parlante") {
    return "Parlante 160";
  }
  return null;
}

type MainCategory = "season" | "tournament";
type SeasonSubTab = "individual" | "teams" | "games";
type TournamentSubTab = "pools" | "knockout" | "podium";

function formatSignedDiff(diff: number): string {
  if (diff > 0) {
    return `+${diff}`;
  }
  return String(diff);
}

function normalizeTargetScore(raw: number): 500 | 600 | 700 | 1000 {
  if (raw === 600 || raw === 700 || raw === 1000) {
    return raw;
  }
  return 500;
}

function groupKoMatchesIntoPairs(
  matches: KnockoutMatchView[],
): KnockoutMatchView[][] {
  const pairs: KnockoutMatchView[][] = [];
  for (let i = 0; i < matches.length; i += 2) {
    const first = matches[i];
    const second = matches[i + 1];
    if (first !== undefined && second !== undefined) {
      pairs.push([first, second]);
    } else if (first !== undefined) {
      pairs.push([first]);
    }
  }
  return pairs;
}

const CL_BRACKET_COLUMNS: ReadonlyArray<{
  phase: KnockoutMatchView["phase"];
  label: string;
  targetLabel: string;
}> = [
  { phase: "round_of_16", label: "Huitièmes", targetLabel: "500 pts" },
  { phase: "quarterfinals", label: "Quarts", targetLabel: "600 pts" },
  { phase: "semifinals", label: "Demi-finales", targetLabel: "700 pts" },
  { phase: "final", label: "Grande Finale", targetLabel: "1000 pts" },
];

interface OrderedTournamentStandingRow {
  rank: number;
  teamId: string;
  pairLabel: string;
  pointsScored: number;
  matchesWon: number;
  matchesLost: number;
  stageLabel: string;
  stagePriority: number;
}

/**
 * Classe toutes les equipes d'un tournoi dans l'ordre sportif reel :
 * Vainqueurs (#1) -> Finalistes (#2) -> Demi-finalistes (#3-4) -> Quarts -> 8es -> Poules.
 */
function buildOrderedTournamentStandings(
  state: UnifiedTournamentState,
): OrderedTournamentStandingRow[] {
  const finalMatch = state.matches.find((m) => m.phase === "final") ?? null;
  const semiMatches = state.matches.filter((m) => m.phase === "semifinals");
  const qfMatches = state.matches.filter((m) => m.phase === "quarterfinals");
  const r16Matches = state.matches.filter((m) => m.phase === "round_of_16");

  const rows: OrderedTournamentStandingRow[] = state.teams.map((t) => {
    let wins = 0;
    let losses = 0;
    let pts = 0;
    for (const m of state.matches) {
      if (m.status !== "completed" && m.status !== "forfeit") {
        continue;
      }
      if (m.teamAId === t.id) {
        pts += m.scoreTeamA;
        if (m.winnerTeamId === t.id) {
          wins += 1;
        } else {
          losses += 1;
        }
      } else if (m.teamBId === t.id) {
        pts += m.scoreTeamB;
        if (m.winnerTeamId === t.id) {
          wins += 1;
        } else {
          losses += 1;
        }
      }
    }

    let stagePriority = 6;
    let stageLabel = "Poules";
    if (
      finalMatch !== null &&
      (finalMatch.status === "completed" || finalMatch.status === "forfeit") &&
      finalMatch.winnerTeamId !== null
    ) {
      if (finalMatch.winnerTeamId === t.id) {
        stagePriority = 1;
        stageLabel = "Vainqueurs";
      } else if (finalMatch.teamAId === t.id || finalMatch.teamBId === t.id) {
        stagePriority = 2;
        stageLabel = "Finalistes";
      }
    } else if (
      finalMatch !== null &&
      (finalMatch.teamAId === t.id || finalMatch.teamBId === t.id)
    ) {
      stagePriority = 2;
      stageLabel = "Finale";
    }

    if (stagePriority === 6) {
      const inSemi = semiMatches.some(
        (m) => m.teamAId === t.id || m.teamBId === t.id,
      );
      if (inSemi) {
        stagePriority = 3;
        stageLabel = "Demi-finalistes";
      }
    }
    if (stagePriority === 6) {
      const inQf = qfMatches.some(
        (m) => m.teamAId === t.id || m.teamBId === t.id,
      );
      if (inQf) {
        stagePriority = 4;
        stageLabel = "Quarts de finale";
      }
    }
    if (stagePriority === 6) {
      const inR16 = r16Matches.some(
        (m) => m.teamAId === t.id || m.teamBId === t.id,
      );
      if (inR16) {
        stagePriority = 5;
        stageLabel = "Huitièmes de finale";
      }
    }

    return {
      rank: 0,
      teamId: t.id,
      pairLabel: formatPlayersPrimaryName(t.player1Name, t.player2Name),
      pointsScored: pts,
      matchesWon: wins,
      matchesLost: losses,
      stageLabel,
      stagePriority,
    };
  });

  rows.sort((a, b) => {
    if (a.stagePriority !== b.stagePriority) {
      return a.stagePriority - b.stagePriority;
    }
    if (b.matchesWon !== a.matchesWon) {
      return b.matchesWon - a.matchesWon;
    }
    if (b.pointsScored !== a.pointsScored) {
      return b.pointsScored - a.pointsScored;
    }
    return a.pairLabel.localeCompare(b.pairLabel, "fr");
  });

  return rows.map((row, idx) => ({
    ...row,
    rank: idx + 1,
  }));
}

function buildLiveClassementDataset(
  state: UnifiedTournamentState,
  summary: DerivedTournamentSummary,
  staticFallback: ClassementFullDataset,
): ClassementFullDataset {
  if (summary.qualification === null) {
    return {
      ...staticFallback,
      tournamentTitle: state.tournament.title,
      eventDateLabel: state.tournament.eventDateLabel,
      schoolYear: state.tournament.schoolYear,
    };
  }

  const teamMetaById: Record<string, TeamBinomeMeta> = {};
  for (const team of state.teams) {
    let assignedTable = 1;
    const pool = state.pools.find((p) =>
      p.teams.some((pt) => pt.teamId === team.id),
    );
    if (pool !== undefined) {
      assignedTable = pool.assignedTableStart;
    }
    teamMetaById[team.id] = {
      teamId: team.id,
      teamName: team.teamName,
      player1Name: team.player1Name,
      player2Name: team.player2Name,
      promotionLabel: team.promotionLabel,
      tableNumber: assignedTable,
    };
  }

  const qualifiedLookup: Record<
    string,
    ClassementFullDataset["qualification"]["qualifiedTeams"][number]
  > = {};
  for (const q of summary.qualification.qualifiedTeams) {
    qualifiedLookup[q.teamId] = q;
  }

  const knockoutMatches: KnockoutMatchView[] = summary.knockoutMatches.map(
    (km) => {
      let status: KnockoutMatchView["status"] = "pending";
      if (km.status === "completed" || km.status === "forfeit") {
        status = "completed";
      } else if (km.status === "in_progress") {
        status = "in_progress";
      }
      return {
        id: km.id,
        phase: km.phase,
        roundNumber: km.roundNumber,
        slot: km.slot,
        tableNumber: km.tableNumber ?? km.slot,
        targetScore: normalizeTargetScore(km.targetScore),
        seedA: km.seedA ?? 0,
        seedB: km.seedB ?? 0,
        teamAId: km.teamAId ?? `pending-a-${km.id}`,
        teamAName: km.teamAPlayers,
        teamABinome: km.teamANickname ?? "",
        teamBId: km.teamBId ?? `pending-b-${km.id}`,
        teamBName: km.teamBPlayers,
        teamBBinome: km.teamBNickname ?? "",
        scoreTeamA: km.scoreTeamA,
        scoreTeamB: km.scoreTeamB,
        status,
        winnerTeamId: km.winnerTeamId,
        nextMatchId: km.nextMatchId,
        nextMatchSlot: km.nextMatchSlot,
        highlightNote: km.highlightNote,
      };
    },
  );

  // Calcul reel du podium (Vainqueurs, Finalistes, Demi-finalistes)
  const totalPointsByTeam = new Map<string, number>();
  for (const m of state.matches) {
    if (m.status !== "completed" && m.status !== "forfeit") {
      continue;
    }
    if (m.teamAId !== null) {
      totalPointsByTeam.set(
        m.teamAId,
        (totalPointsByTeam.get(m.teamAId) ?? 0) + m.scoreTeamA,
      );
    }
    if (m.teamBId !== null) {
      totalPointsByTeam.set(
        m.teamBId,
        (totalPointsByTeam.get(m.teamBId) ?? 0) + m.scoreTeamB,
      );
    }
  }

  let podium = staticFallback.eveningStats.podium;
  const finalMatch = state.matches.find((m) => m.phase === "final") ?? null;
  if (
    finalMatch !== null &&
    (finalMatch.status === "completed" || finalMatch.status === "forfeit") &&
    finalMatch.winnerTeamId !== null
  ) {
    const winId = finalMatch.winnerTeamId;
    let loseId = finalMatch.teamAId;
    let winScore = finalMatch.scoreTeamB;
    let loseScore = finalMatch.scoreTeamA;
    let winSeed = finalMatch.seedB ?? 1;
    let loseSeed = finalMatch.seedA ?? 2;

    if (winId === finalMatch.teamAId) {
      loseId = finalMatch.teamBId;
      winScore = finalMatch.scoreTeamA;
      loseScore = finalMatch.scoreTeamB;
      winSeed = finalMatch.seedA ?? 1;
      loseSeed = finalMatch.seedB ?? 2;
    }

    const winTeam = findUnifiedTeam(state.teams, winId);
    const loseTeam = findUnifiedTeam(state.teams, loseId);

    let winName = "Vainqueurs";
    if (winTeam !== null) {
      winName = formatPlayersPrimaryName(
        winTeam.player1Name,
        winTeam.player2Name,
      );
    }
    let loseName = "Finalistes";
    if (loseTeam !== null) {
      loseName = formatPlayersPrimaryName(
        loseTeam.player1Name,
        loseTeam.player2Name,
      );
    }

    const semifinalists: Array<{
      teamName: string;
      binome: string;
      seed: number;
      semiScore: string;
      totalEveningPoints: number;
    }> = [];
    for (const sf of state.matches) {
      if (
        sf.phase !== "semifinals" ||
        (sf.status !== "completed" && sf.status !== "forfeit") ||
        sf.winnerTeamId === null
      ) {
        continue;
      }
      let sfLoserId = sf.teamAId;
      let sfLoserSeed = sf.seedA ?? 3;
      let sfScoreStr = `${sf.scoreTeamA} – ${sf.scoreTeamB}`;
      if (sf.winnerTeamId === sf.teamAId) {
        sfLoserId = sf.teamBId;
        sfLoserSeed = sf.seedB ?? 4;
        sfScoreStr = `${sf.scoreTeamB} – ${sf.scoreTeamA}`;
      }
      const sfLoser = findUnifiedTeam(state.teams, sfLoserId);
      if (sfLoser !== null) {
        const label = formatPlayersPrimaryName(
          sfLoser.player1Name,
          sfLoser.player2Name,
        );
        semifinalists.push({
          teamName: label,
          binome: label,
          seed: sfLoserSeed,
          semiScore: sfScoreStr,
          totalEveningPoints: totalPointsByTeam.get(sfLoser.id) ?? 0,
        });
      }
    }

    let loseEveningPoints = loseScore;
    if (loseId !== null) {
      loseEveningPoints = totalPointsByTeam.get(loseId) ?? loseScore;
    }

    podium = {
      winner: {
        teamName: winName,
        binome: winName,
        seed: winSeed,
        finalScore: `${winScore} – ${loseScore}`,
        totalEveningPoints: totalPointsByTeam.get(winId) ?? winScore,
      },
      finalist: {
        teamName: loseName,
        binome: loseName,
        seed: loseSeed,
        finalScore: `${loseScore} – ${winScore}`,
        totalEveningPoints: loseEveningPoints,
      },
      semifinalists,
    };
  }

  return {
    ...staticFallback,
    tournamentTitle: state.tournament.title,
    eventDateLabel: state.tournament.eventDateLabel,
    schoolYear: state.tournament.schoolYear,
    teamMetaById,
    qualification: summary.qualification,
    qualifiedLookup,
    knockoutMatches,
    eveningStats: {
      ...staticFallback.eveningStats,
      tournamentTitle: state.tournament.title,
      eventDateLabel: state.tournament.eventDateLabel,
      schoolYear: state.tournament.schoolYear,
      totalTeams: state.teams.length,
      totalDealsPlayed: summary.totalDealsPlayed,
      totalPointsScoredAllMatches: summary.totalPointsAllMatches,
      podium,
    },
  };
}

/**
 * Vue Classement refondue :
 * - Categorie 1 (par defaut) : SAISON 2026-2027 (Individuel en premier, puis Equipes)
 * - Categorie 2 : TOURNOIS (desactivee tant qu'aucun tournoi n'est lance ni archive ; selecteur de tournois precedents)
 * - Design editorial minimaliste sans bruit visuel, exports en petites icones discretes.
 */
export function ClassementView() {
  const router = useRouter();
  const { state, summary, hydrated } = useTournamentStore();
  const {
    games: casualGames,
    directory: playerDirectory,
    archivedTournaments,
    adjustments,
    playerAliases,
  } = useCasualGamesStore();
  const { account: clubAccount, verifiedPseudos } = useClubAccount();
  const equippedBadgesMap = useAllEquippedBadgesMap();

  const [mainCategory, setMainCategory] = useState<MainCategory>("season");
  const [seasonTab, setSeasonTab] = useState<SeasonSubTab>("individual");
  const [rankingPeriod, setRankingPeriod] =
    useState<RankingPeriodId>("year_2027");
  const [selectedMonthKey, setSelectedMonthKey] = useState<string>("");
  const [tournamentTab, setTournamentTab] = useState<TournamentSubTab>("pools");
  const [selectedTournamentId, setSelectedTournamentId] =
    useState<string>("live");

  const [searchQuery, setSearchQuery] = useState<string>("");

  const [selectedPoolNumber, setSelectedPoolNumber] = useState<number>(0);
  const [expandedPlayerKey, setExpandedPlayerKey] = useState<string | null>(
    null,
  );
  const [expandedTeamKey, setExpandedTeamKey] = useState<string | null>(null);
  const [highlightedRowKey, setHighlightedRowKey] = useState<string | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const [expandedMatchAccordionKey, setExpandedMatchAccordionKey] = useState<
    string | null
  >(null);
  const [reportingTarget, setReportingTarget] = useState<{
    gameId: string;
    dealNumber: number | null;
    matchLabel: string;
  } | null>(null);
  const [reportReason, setReportReason] = useState<string>(
    CL_DISPUTE_REASONS[0] ?? "Triche / Score trafiqué",
  );
  const [reportNote, setReportNote] = useState<string>("");
  const [reportStatusMsg, setReportStatusMsg] = useState<string | null>(null);
  const [showScoringRulesModal, setShowScoringRulesModal] =
    useState<boolean>(false);
  const [claimBusyKey, setClaimBusyKey] = useState<string | null>(null);
  const [claimFeedback, setClaimFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [dismissedMergeKeys, setDismissedMergeKeys] = useState<string[]>([]);

  useEffect(() => {
    if (typeof window === "undefined" || clubAccount === null) {
      setDismissedMergeKeys([]);
      return;
    }
    const storageKey = `coincheirb-dismissed-merges-${normalizeComparisonKey(clubAccount.pseudo)}`;
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw !== null && raw.length > 0) {
        const parsed: unknown = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          setDismissedMergeKeys(
            parsed.filter((item): item is string => typeof item === "string"),
          );
          return;
        }
      }
    } catch {
      // Ignore
    }
    setDismissedMergeKeys([]);
  }, [clubAccount]);

  function handleDismissMergeSuggestion(playerKey: string) {
    setDismissedMergeKeys((prev) => {
      if (prev.includes(playerKey)) {
        return prev;
      }
      const next = [...prev, playerKey];
      if (typeof window !== "undefined" && clubAccount !== null) {
        const storageKey = `coincheirb-dismissed-merges-${normalizeComparisonKey(clubAccount.pseudo)}`;
        try {
          window.localStorage.setItem(storageKey, JSON.stringify(next));
        } catch {
          // Ignore
        }
      }
      return next;
    });
  }

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get("tab");
    const subParam = params.get("sub");
    const periodParam = params.get("period");
    const monthParam = params.get("month");
    if (tabParam === "tournament") {
      setMainCategory("tournament");
    }
    if (
      periodParam === "all_time" ||
      periodParam === "year_2027" ||
      periodParam === "year_2026" ||
      periodParam === "month"
    ) {
      setRankingPeriod(periodParam);
    }
    if (monthParam !== null && /^\d{4}-\d{2}$/.test(monthParam)) {
      setSelectedMonthKey(monthParam);
    }
    if (subParam === "bracket" || subParam === "knockout") {
      setTournamentTab("knockout");
    } else if (subParam === "pools") {
      setTournamentTab("pools");
    } else if (subParam === "podium") {
      setTournamentTab("podium");
    }
  }, []);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  // Clic sur une marche du podium : ouvre le profil joueur ou le duo
  function handleSelectPodiumKey(keyId: string) {
    if (seasonTab === "individual") {
      router.push(`/joueur/${encodeURIComponent(keyId)}`);
      return;
    }
    setExpandedTeamKey(keyId);
    setHighlightedRowKey(keyId);
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedRowKey(null);
    }, 1600);
    window.requestAnimationFrame(() => {
      const targetRow = document.querySelector(`[data-row-key="${CSS.escape(keyId)}"]`);
      if (targetRow !== null) {
        let scrollBehavior: ScrollBehavior = "smooth";
        if (prefersReducedMotion()) {
          scrollBehavior = "auto";
        }
        targetRow.scrollIntoView({ behavior: scrollBehavior, block: "center" });
      }
    });
  }

  const verifiedKeySet = useMemo(() => {
    const s = new Set<string>();
    for (const p of verifiedPseudos) {
      const k = normalizeComparisonKey(p);
      if (k.length > 0) {
        s.add(k);
      }
    }
    if (clubAccount !== null) {
      s.add(normalizeComparisonKey(clubAccount.pseudo));
      s.add(normalizeComparisonKey(clubAccount.firstName));
    }
    return s;
  }, [verifiedPseudos, clubAccount]);

  const staticDataset = useMemo(() => buildClassementDataset(), []);
  const dataset = useMemo(() => {
    if (!hydrated) {
      return staticDataset;
    }
    return buildLiveClassementDataset(state, summary, staticDataset);
  }, [hydrated, state, summary, staticDataset]);

  const hasLiveTournament =
    hydrated &&
    state.teams.length > 0 &&
    (state.pools.length > 0 || state.matches.length > 0);
  const hasAnyTournamentData =
    hasLiveTournament || archivedTournaments.length > 0;

  const archivedSnapshots = useMemo(() => {
    const out: UnifiedTournamentState[] = [];
    for (const arch of archivedTournaments) {
      if (arch.snapshotState !== undefined && arch.snapshotState !== null) {
        out.push(arch.snapshotState);
      }
    }
    return out;
  }, [archivedTournaments]);

  const availableMonthKeys = useMemo(
    () =>
      listAvailableMonthKeys({
        casualGames,
        activeTournament: state,
        archivedSnapshots,
      }),
    [casualGames, state, archivedSnapshots],
  );

  const effectiveMonthKey = useMemo(() => {
    if (
      selectedMonthKey.length > 0 &&
      availableMonthKeys.includes(selectedMonthKey)
    ) {
      return selectedMonthKey;
    }
    return availableMonthKeys[0] ?? "2026-12";
  }, [selectedMonthKey, availableMonthKeys]);

  const periodData = useMemo(
    () =>
      filterSeasonDataByPeriod({
        casualGames,
        activeTournament: state,
        archivedSnapshots,
        directory: playerDirectory,
        adjustments,
        period: rankingPeriod,
        monthKey: effectiveMonthKey,
        resetDirectoryForCurrentYear: true,
        resolveName: (raw) => resolveCanonicalPlayerName(raw, playerAliases),
      }),
    [
      casualGames,
      state,
      archivedSnapshots,
      playerDirectory,
      adjustments,
      rankingPeriod,
      effectiveMonthKey,
      playerAliases,
    ],
  );

  const liveAnnualLeaderboard = useMemo(() => {
    const base = computeCombinedAnnualLeaderboard(
      periodData.casualGames,
      periodData.activeTournament,
      periodData.directory,
      periodData.archivedSnapshots,
      playerAliases,
    );
    if (periodData.adjustments.length === 0) {
      return base;
    }

    const map = new Map<string, PlayerAnnualStandingLive>();
    for (const p of base) {
      map.set(p.playerKey, { ...p });
    }

    for (const adj of periodData.adjustments) {
      const existing = map.get(adj.playerKey);
      if (existing !== undefined) {
        existing.annualPoints = Math.max(
          100,
          existing.annualPoints + adj.bonusPoints,
        );
        existing.gamesWon = Math.max(0, existing.gamesWon + adj.bonusWins);
        existing.gamesLost = Math.max(0, existing.gamesLost + adj.bonusLosses);
        existing.gamesPlayed = existing.gamesWon + existing.gamesLost;
        existing.casualGames = Math.max(
          0,
          existing.casualGames + adj.bonusWins + adj.bonusLosses,
        );
        existing.isPlaced = existing.casualGames >= PLACEMENT_MIN_GAMES;
        if (existing.gamesPlayed > 0) {
          existing.winRatePercent = Math.round(
            (existing.gamesWon * 100) / existing.gamesPlayed,
          );
        }
      } else {
        const wins = Math.max(0, adj.bonusWins);
        const losses = Math.max(0, adj.bonusLosses);
        const totalG = wins + losses;
        let wr = 0;
        if (totalG > 0) {
          wr = Math.round((wins * 100) / totalG);
        }
        map.set(adj.playerKey, {
          rank: 0,
          isPlaced: totalG >= PLACEMENT_MIN_GAMES,
          playerKey: adj.playerKey,
          displayName: adj.displayName,
          department: "ENSEIRB",
          promoYear: "2A",
          playStyle: "Complet",
          addedByPseudo: "Bureau",
          annualPoints: Math.max(100, INITIAL_ELO_RATING + adj.bonusPoints),
          netBalance: 0,
          gamesPlayed: totalG,
          gamesWon: wins,
          gamesLost: losses,
          winRatePercent: wr,
          currentStreak: 0,
          casualGames: totalG,
          tournamentGames: 0,
          pointsScored: 0,
          pointsConceded: 0,
          capotsCount: 0,
          generalesCount: 0,
          coinchesCount: 0,
          tournamentPoints: 0,
          casualWinPoints: 0,
          casualLossPenaltyPoints: 0,
          bestPartner: null,
          nemesis: null,
          favoriteVictim: null,
        });
      }
    }

    const sorted = Array.from(map.values()).sort((a, b) => {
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

    let placedRank = 0;
    return sorted.map((item) => {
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
  }, [periodData, playerAliases]);

  const liveTeamLeaderboard = useMemo(() => {
    return computeEnseirbTeamLeaderboard(
      periodData.casualGames,
      periodData.activeTournament,
      periodData.directory,
      periodData.archivedSnapshots,
      playerAliases,
    );
  }, [periodData, playerAliases]);

  const playerMatchHistoryMap = useMemo(() => {
    return computePlayerMatchHistoryMap(
      periodData.casualGames,
      periodData.activeTournament,
      periodData.archivedSnapshots,
      playerAliases,
    );
  }, [periodData, playerAliases]);

  const duoMatchHistoryMap = useMemo(() => {
    return computeDuoMatchHistoryMap(
      periodData.casualGames,
      periodData.activeTournament,
      periodData.archivedSnapshots,
      playerAliases,
    );
  }, [periodData, playerAliases]);

  const fuzzyMergeCandidates = useMemo(() => {
    if (clubAccount === null) {
      return [];
    }
    const rawList: FuzzyMergeInputCandidate[] = [];
    const gamesCountByKey = new Map<string, number>();
    for (const row of liveAnnualLeaderboard) {
      gamesCountByKey.set(row.playerKey, row.gamesPlayed);
    }

    const pushTeamPlayers = (
      tState: UnifiedTournamentState,
      sourceLabel: string,
    ) => {
      for (const team of tState.teams) {
        if (team.player1LinkedAccount === null && team.player1Name.trim().length > 0) {
          const pKey = normalizeComparisonKey(team.player1Name);
          rawList.push({
            rawName: team.player1Name,
            sourceLabel,
            partnerName: team.player2Name || null,
            gamesCount: gamesCountByKey.get(pKey) ?? 0,
          });
        }
        if (team.player2LinkedAccount === null && team.player2Name.trim().length > 0) {
          const pKey = normalizeComparisonKey(team.player2Name);
          rawList.push({
            rawName: team.player2Name,
            sourceLabel,
            partnerName: team.player1Name || null,
            gamesCount: gamesCountByKey.get(pKey) ?? 0,
          });
        }
      }
    };

    pushTeamPlayers(state, state.tournament.title || "Tournoi actif");
    for (const arch of archivedTournaments) {
      if (arch.snapshotState !== undefined && arch.snapshotState !== null) {
        pushTeamPlayers(arch.snapshotState, arch.monthLabel || arch.title);
      }
    }

    for (const row of liveAnnualLeaderboard) {
      rawList.push({
        rawName: row.displayName,
        sourceLabel: "Classement BAR",
        partnerName: row.bestPartner?.name ?? null,
        gamesCount: row.gamesPlayed,
      });
    }

    return findFuzzyMergeCandidates({
      accountPseudo: clubAccount.pseudo,
      accountFirstName: clubAccount.firstName,
      candidates: rawList,
      verifiedKeySet,
      dismissedKeys: new Set(dismissedMergeKeys),
      extraAliases: playerAliases,
    });
  }, [
    clubAccount,
    liveAnnualLeaderboard,
    state,
    archivedTournaments,
    verifiedKeySet,
    dismissedMergeKeys,
    playerAliases,
  ]);

  function handleSubmitClassementDispute() {
    if (reportingTarget === null) {
      return;
    }
    let reporter = "Joueur";
    if (clubAccount !== null) {
      reporter = `${clubAccount.firstName} (@${clubAccount.pseudo})`;
    }
    let fullReason = reportReason;
    if (reportingTarget.dealNumber !== null) {
      fullReason = `[Donne #${reportingTarget.dealNumber}] ${fullReason}`;
    }
    if (reportNote.trim().length > 0) {
      fullReason = `${fullReason} — ${reportNote.trim()}`;
    }
    reportCasualGameDisputeInStore({
      gameId: reportingTarget.gameId,
      reportedBy: reporter,
      reason: fullReason,
      dealNumber: reportingTarget.dealNumber,
    });
    setReportingTarget(null);
    setReportNote("");
    setReportStatusMsg(
      "Signalement envoyé à l'Admin ! Il pourra inspecter les donnes, modifier les points ou sanctionner.",
    );
  }

  function renderDealsAccordionBody(params: {
    deals: readonly PlayerMatchHistoryDeal[];
    casualGameId: string | null;
    matchLabel: string;
    disputeDealNumber: number | null;
    disputeStatus: "open" | "resolved" | null;
  }) {
    if (params.deals.length === 0) {
      return (
        <div
          style={{
            fontSize: "11.5px",
            color: "var(--ink-muted)",
            padding: "6px 8px",
          }}
        >
          Aucune donne détaillée enregistrée pour ce match.
        </div>
      );
    }
    let cumulA = 0;
    let cumulB = 0;
    return (
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: "4px",
          marginTop: "6px",
        }}
      >
        {params.deals.map((d) => {
          cumulA += d.pointsTeamA;
          cumulB += d.pointsTeamB;
          const tagLbl = formatDealTagShort(d.specialTag);
          const isFlaggedDeal =
            params.disputeStatus === "open" &&
            params.disputeDealNumber === d.dealNumber;
          let bg = "var(--bg-card)";
          let bdr = "1px solid var(--border-subtle)";
          if (isFlaggedDeal) {
            bg = "rgba(200, 52, 43, 0.1)";
            bdr = "1px solid #C8342B";
          }
          return (
            <div
              key={d.id}
              className="tabular-nums"
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "8px",
                flexWrap: "wrap",
                padding: "5px 8px",
                borderRadius: "6px",
                backgroundColor: bg,
                border: bdr,
                fontSize: "11.5px",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "6px",
                  flexWrap: "wrap",
                }}
              >
                <strong>Donne #{d.dealNumber}</strong>
                <span>
                  +{d.pointsTeamA} / +{d.pointsTeamB}
                </span>
                <span style={{ color: "var(--ink-muted)" }}>
                  (Cumul {cumulA} – {cumulB})
                </span>
                {tagLbl !== null && (
                  <span
                    className="badge badge-amber"
                    style={{ fontSize: "9.5px", padding: "1px 5px" }}
                  >
                    {tagLbl}
                  </span>
                )}
              </div>

              {params.casualGameId !== null && (
                <button
                  type="button"
                  className="btn btn-sm btn-ghost-danger"
                  style={{
                    minHeight: "22px",
                    padding: "0 7px",
                    borderRadius: "999px",
                    fontSize: "10.5px",
                  }}
                  onClick={() => {
                    if (params.casualGameId !== null) {
                      setReportingTarget({
                        gameId: params.casualGameId,
                        dealNumber: d.dealNumber,
                        matchLabel: params.matchLabel,
                      });
                      setReportReason("Erreur de points sur cette donne");
                    }
                  }}
                >
                  Signaler D{d.dealNumber}
                </button>
              )}
            </div>
          );
        })}
      </div>
    );
  }

  const filteredIndividuals = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (q.length === 0) {
      return liveAnnualLeaderboard;
    }
    return liveAnnualLeaderboard.filter((p) => {
      return (
        p.displayName.toLowerCase().includes(q) ||
        p.department.toLowerCase().includes(q) ||
        p.promoYear.toLowerCase().includes(q)
      );
    });
  }, [liveAnnualLeaderboard, searchQuery]);

  const filteredTeams = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (q.length === 0) {
      return liveTeamLeaderboard;
    }
    return liveTeamLeaderboard.filter(
      (t) =>
        t.pairLabel.toLowerCase().includes(q) ||
        (t.teamNickname !== null && t.teamNickname.toLowerCase().includes(q)) ||
        t.promotionLabel.toLowerCase().includes(q),
    );
  }, [liveTeamLeaderboard, searchQuery]);

  const activeArchivedTournament = useMemo(() => {
    if (selectedTournamentId === "live") {
      return null;
    }
    return (
      archivedTournaments.find((t) => t.id === selectedTournamentId) ?? null
    );
  }, [selectedTournamentId, archivedTournaments]);

  const displayedTournamentDataset = useMemo(() => {
    if (
      activeArchivedTournament !== null &&
      activeArchivedTournament.snapshotState !== undefined
    ) {
      const archSummary = deriveTournamentViews(
        activeArchivedTournament.snapshotState,
      );
      return buildLiveClassementDataset(
        activeArchivedTournament.snapshotState,
        archSummary,
        staticDataset,
      );
    }
    return dataset;
  }, [activeArchivedTournament, dataset, staticDataset]);

  const activeTournamentStateForView = useMemo(() => {
    if (
      activeArchivedTournament !== null &&
      activeArchivedTournament.snapshotState !== undefined
    ) {
      return activeArchivedTournament.snapshotState;
    }
    return state;
  }, [activeArchivedTournament, state]);

  const orderedTournamentStandings = useMemo(() => {
    return buildOrderedTournamentStandings(activeTournamentStateForView);
  }, [activeTournamentStateForView]);

  const activeTournamentExcludedFromAnnual = useMemo(() => {
    return isUploadedNonRankedExcelTournament(activeTournamentStateForView);
  }, [activeTournamentStateForView]);

  const activeTournamentFinalSummary = useMemo(() => {
    const finalMatch =
      activeTournamentStateForView.matches.find((m) => m.phase === "final") ??
      null;
    if (
      finalMatch !== null &&
      (finalMatch.status === "completed" || finalMatch.status === "forfeit") &&
      finalMatch.winnerTeamId !== null
    ) {
      const winnerTeam = findUnifiedTeam(
        activeTournamentStateForView.teams,
        finalMatch.winnerTeamId,
      );
      let loserTeamId = finalMatch.teamAId;
      let winScore = finalMatch.scoreTeamB;
      let loseScore = finalMatch.scoreTeamA;
      if (finalMatch.winnerTeamId === finalMatch.teamAId) {
        loserTeamId = finalMatch.teamBId;
        winScore = finalMatch.scoreTeamA;
        loseScore = finalMatch.scoreTeamB;
      }
      const loserTeam = findUnifiedTeam(
        activeTournamentStateForView.teams,
        loserTeamId,
      );
      let winnerLabel = "Vainqueurs";
      if (winnerTeam !== null) {
        winnerLabel = formatPlayersPrimaryName(
          winnerTeam.player1Name,
          winnerTeam.player2Name,
        );
      }
      let finalistLabel = "Finalistes";
      if (loserTeam !== null) {
        finalistLabel = formatPlayersPrimaryName(
          loserTeam.player1Name,
          loserTeam.player2Name,
        );
      }
      return {
        hasWinner: true,
        winnerLabel,
        finalistLabel,
        scoreLabel: `${winScore} – ${loseScore}`,
        semifinalists: displayedTournamentDataset.eveningStats.podium.semifinalists,
      };
    }

    if (
      activeArchivedTournament !== null &&
      activeArchivedTournament.winnerPairLabel.trim().length > 0
    ) {
      return {
        hasWinner: true,
        winnerLabel: activeArchivedTournament.winnerPairLabel,
        finalistLabel: activeArchivedTournament.finalistPairLabel,
        scoreLabel: null,
        semifinalists: displayedTournamentDataset.eveningStats.podium.semifinalists,
      };
    }

    return {
      hasWinner: false,
      winnerLabel: "",
      finalistLabel: "",
      scoreLabel: null,
      semifinalists: [],
    };
  }, [
    activeTournamentStateForView,
    activeArchivedTournament,
    displayedTournamentDataset.eveningStats.podium.semifinalists,
  ]);

  const visiblePools = useMemo(() => {
    if (selectedPoolNumber === 0) {
      return displayedTournamentDataset.qualification.pools;
    }
    return displayedTournamentDataset.qualification.pools.filter(
      (p) => p.poolNumber === selectedPoolNumber,
    );
  }, [displayedTournamentDataset.qualification.pools, selectedPoolNumber]);

  let tournamentBtnTitle = "Aucun tournoi lancé ni archivé pour le moment";
  let tournamentBtnOpacity = 0.45;
  let tournamentBtnCursor = "not-allowed";
  if (hasAnyTournamentData) {
    tournamentBtnTitle =
      "Voir le tournoi en cours ou les tournois précédents";
    tournamentBtnOpacity = 1;
    tournamentBtnCursor = "pointer";
  }

  return (
    <div className="classement-shell">
      {/* EN-TETE EPURE */}
      <header
        style={{
          display: "flex",
          flexDirection: "column",
          gap: "12px",
          paddingBottom: "8px",
          borderBottom: "1px solid var(--border-subtle)",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "12px",
            flexWrap: "wrap",
          }}
        >
          <div>
            <span className="eyebrow">
              <span>ENSEIRB-MATMECA · {dataset.schoolYear}</span>
            </span>
            <h1
              className="font-display"
              style={{
                margin: "2px 0 0",
                fontSize: "clamp(32px, 6vw, 44px)",
                fontWeight: 800,
                textTransform: "uppercase",
                lineHeight: 0.98,
              }}
            >
              Classement
            </h1>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "8px",
              flexWrap: "wrap",
              flex: "1 1 280px",
              justifyContent: "flex-end",
            }}
          >
            <Link href="/recap-2026" className="cl-recap-header-btn">
              <SparklesIcon size={14} />
              <span>Stories 2026</span>
            </Link>

            <div className="segmented" style={{ maxWidth: "340px", flex: "1 1 220px" }}>
            <button
              type="button"
              className="segmented-btn"
              data-active={String(mainCategory === "season")}
              onClick={() => setMainCategory("season")}
            >
              Général
            </button>

            <button
              type="button"
              className="segmented-btn"
              data-active={String(mainCategory === "tournament")}
              disabled={!hasAnyTournamentData}
              onClick={() => {
                if (!hasAnyTournamentData) {
                  return;
                }
                setMainCategory("tournament");
                if (!hasLiveTournament && archivedTournaments[0] !== undefined) {
                  setSelectedTournamentId(archivedTournaments[0].id);
                }
              }}
              title={tournamentBtnTitle}
              style={{
                opacity: tournamentBtnOpacity,
                cursor: tournamentBtnCursor,
              }}
            >
              {hasAnyTournamentData && "Tournois"}
              {!hasAnyTournamentData && "Tournoi (non lancé)"}
            </button>
          </div>
          </div>
        </div>

        {reportStatusMsg !== null && (
          <div className="banner banner-pass" role="status">
            <CheckIcon size={15} />
            <span>{reportStatusMsg}</span>
          </div>
        )}
      </header>

      {/* ====================================================================
          CATEGORIE 1 : SAISON (INDIVIDUEL PAR DEFAUT, PUIS EQUIPES)
         ==================================================================== */}
      {mainCategory === "season" && (
        <section
          aria-label="Classement multi-périodes"
          style={{ display: "flex", flexDirection: "column", gap: "14px" }}
        >
          {/* SÉLECTEUR DE PÉRIODES */}
          <div className="cl-period-bar" role="region" aria-label="Filtrer par période">
            <div className="cl-period-pills">
              <button
                type="button"
                className="cl-period-pill"
                data-active={String(rankingPeriod === "year_2027")}
                onClick={() => setRankingPeriod("year_2027")}
              >
                Année 2027
              </button>
              <button
                type="button"
                className="cl-period-pill"
                data-active={String(rankingPeriod === "month")}
                onClick={() => setRankingPeriod("month")}
              >
                Au mois
              </button>
              <button
                type="button"
                className="cl-period-pill"
                data-active={String(rankingPeriod === "all_time")}
                onClick={() => setRankingPeriod("all_time")}
              >
                Toute la vie
              </button>
              <button
                type="button"
                className="cl-period-pill"
                data-active={String(rankingPeriod === "year_2026")}
                onClick={() => setRankingPeriod("year_2026")}
              >
                Archive 2026
              </button>
              {rankingPeriod === "month" && (
                <select
                  aria-label="Choisir le mois"
                  className="cl-month-select"
                  value={effectiveMonthKey}
                  onChange={(e) => setSelectedMonthKey(e.target.value)}
                >
                  {availableMonthKeys.map((ym) => (
                    <option key={ym} value={ym}>
                      {formatFrenchMonthYear(ym)}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <span className="cl-period-summary">
              {getPeriodLabel(rankingPeriod, effectiveMonthKey)}
            </span>
          </div>

          {rankingPeriod === "year_2027" && periodData.casualGames.length === 0 && (
            <Link href="/recap-2026" className="cl-recap-banner">
              <span style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
                <SparklesIcon size={15} />
                <span>
                  Bonne année 2027 : tous les joueurs repartent à 1000 Elo !
                  Découvre les Stories et le Récap 2026
                </span>
              </span>
              <ArrowRightIcon size={16} />
            </Link>
          )}

          {rankingPeriod === "year_2026" && (
            <Link href="/recap-2026" className="cl-recap-banner">
              <span style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
                <SparklesIcon size={15} />
                <span>
                  Archive 2026 clôturée — ouvre le Récap &amp; les Stories 2026
                  de tous les joueurs
                </span>
              </span>
              <ArrowRightIcon size={16} />
            </Link>
          )}

          {/* BARRE DE SOUS-ONGLETS + RECHERCHE */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "10px",
              flexWrap: "wrap",
            }}
          >
            <div style={{ display: "inline-flex", gap: "6px", flexWrap: "wrap" }}>
              <button
                type="button"
                className="pool-pill-btn"
                data-active={String(seasonTab === "individual")}
                onClick={() => setSeasonTab("individual")}
              >
                <UsersIcon size={14} />
                <span>Individuel ({filteredIndividuals.length})</span>
              </button>

              <button
                type="button"
                className="pool-pill-btn"
                data-active={String(seasonTab === "teams")}
                onClick={() => setSeasonTab("teams")}
              >
                <TrophyIcon size={14} />
                <span>Duos ({filteredTeams.length})</span>
              </button>

              <button
                type="button"
                className="pool-pill-btn"
                data-active={String(seasonTab === "games")}
                onClick={() => setSeasonTab("games")}
              >
                <TableCardsIcon size={14} />
                <span>Parties ({periodData.casualGames.length})</span>
              </button>
            </div>

            <input
              type="search"
              className="field-input"
              style={{
                maxWidth: "240px",
                flex: "1 1 180px",
                minHeight: "36px",
                fontSize: "13px",
              }}
              placeholder="Rechercher un prénom..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          {/* PODIUM MIS EN AVANT AVEC COULEURS CHANGEANTES POUR LE #1 */}
          {(seasonTab === "individual" || seasonTab === "teams") && (() => {
            interface PodiumSlotView {
              place: 1 | 2 | 3;
              keyId: string | null;
              name: string;
              points: number;
              netBalance: number;
              isEmpty: boolean;
            }

            const slots: [PodiumSlotView, PodiumSlotView, PodiumSlotView] = [
              {
                place: 2,
                keyId: null,
                name: "À prendre",
                points: INITIAL_ELO_RATING,
                netBalance: 0,
                isEmpty: true,
              },
              {
                place: 1,
                keyId: null,
                name: "À prendre",
                points: INITIAL_ELO_RATING,
                netBalance: 0,
                isEmpty: true,
              },
              {
                place: 3,
                keyId: null,
                name: "À prendre",
                points: INITIAL_ELO_RATING,
                netBalance: 0,
                isEmpty: true,
              },
            ];

            if (seasonTab === "individual") {
              const placedIndividuals = filteredIndividuals.filter(
                (p) => p.isPlaced,
              );
              const p1 = placedIndividuals[0];
              const p2 = placedIndividuals[1];
              const p3 = placedIndividuals[2];
              if (p1 !== undefined) {
                slots[1] = {
                  place: 1,
                  keyId: p1.playerKey,
                  name: p1.displayName,
                  points: p1.annualPoints,
                  netBalance: p1.netBalance,
                  isEmpty: false,
                };
              }
              if (p2 !== undefined) {
                slots[0] = {
                  place: 2,
                  keyId: p2.playerKey,
                  name: p2.displayName,
                  points: p2.annualPoints,
                  netBalance: p2.netBalance,
                  isEmpty: false,
                };
              }
              if (p3 !== undefined) {
                slots[2] = {
                  place: 3,
                  keyId: p3.playerKey,
                  name: p3.displayName,
                  points: p3.annualPoints,
                  netBalance: p3.netBalance,
                  isEmpty: false,
                };
              }
            } else {
              const placedTeams = filteredTeams.filter((t) => t.isPlaced);
              const t1 = placedTeams[0];
              const t2 = placedTeams[1];
              const t3 = placedTeams[2];
              if (t1 !== undefined) {
                slots[1] = {
                  place: 1,
                  keyId: t1.teamKey,
                  name: t1.pairLabel,
                  points: t1.teamPoints,
                  netBalance: t1.netBalance,
                  isEmpty: false,
                };
              }
              if (t2 !== undefined) {
                slots[0] = {
                  place: 2,
                  keyId: t2.teamKey,
                  name: t2.pairLabel,
                  points: t2.teamPoints,
                  netBalance: t2.netBalance,
                  isEmpty: false,
                };
              }
              if (t3 !== undefined) {
                slots[2] = {
                  place: 3,
                  keyId: t3.teamKey,
                  name: t3.pairLabel,
                  points: t3.teamPoints,
                  netBalance: t3.netBalance,
                  isEmpty: false,
                };
              }
            }

            return (
              <div key={`podium-${seasonTab}`} className="cl-podium-stage">
                <div className="cl-podium-stage-head">
                  <span className="cl-podium-stage-eyebrow">
                    <TrophyIcon size={14} />
                    <span>Podium Coinch&apos;Eirb</span>
                  </span>
                  <button
                    type="button"
                    className="cl-podium-rules-btn"
                    onClick={() => setShowScoringRulesModal((prev) => !prev)}
                  >
                    {showScoringRulesModal && "Masquer barème"}
                    {!showScoringRulesModal && "Barème ?"}
                  </button>
                </div>

                {showScoringRulesModal && (
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
                      gap: "10px",
                      padding: "12px",
                      borderRadius: "10px",
                      backgroundColor: "rgba(255, 253, 248, 0.06)",
                      border: "1px solid rgba(255, 253, 248, 0.14)",
                      fontSize: "12px",
                      color: "#e8dfd2",
                    }}
                  >
                    <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                      <strong
                        className="font-display"
                        style={{
                          fontSize: "16px",
                          textTransform: "uppercase",
                          color: "#E8A628",
                        }}
                      >
                        1. Système Elo 2v2 Coinche (Départ 1000) &amp; Placement
                      </strong>
                      <div>
                        • <strong>Départ à 1000 Elo (courbe coinche / 550)</strong> : <strong>égalité stricte entre coéquipiers</strong> (les deux partenaires gagnent ou perdent toujours exactement le même Elo), somme nulle sur matchs équilibrés, et <strong>pression anti-farm</strong> quand deux têtes de classement jouent ensemble contre moins forts (gain ×0.70, défaite ×1.30). Amorti{" "}
                        <strong className="tabular-nums">−25 %</strong> uniquement si les deux coéquipiers sont sous 1000 Elo.
                      </div>
                      <div>
                        • <strong>Placement ({PLACEMENT_MIN_GAMES} parties au BAR)</strong> : il faut au moins{" "}
                        <strong className="tabular-nums">{PLACEMENT_MIN_GAMES} parties classées au BAR</strong> (≥ 500 pts) pour entrer dans le classement annuel et sur le Podium (les tournois ont leur classement dédié dans l&apos;onglet Tournois).
                      </div>
                      <div>
                        • <strong>Tournois officiels (palier final fixe, non cumulatif)</strong> : on n&apos;additionne jamais les matchs du tournoi, seul le stade final atteint compte.{" "}
                        <strong>Éliminé en poules :</strong>{" "}
                        <strong className="tabular-nums" style={{ color: "#E06C65" }}>−25 Elo</strong>{" "}
                        · <strong>Sorti des poules (même repêché) :</strong>{" "}
                        8es <strong className="tabular-nums" style={{ color: "#7DD3A2" }}>+25</strong> ·{" "}
                        Quarts <strong className="tabular-nums" style={{ color: "#7DD3A2" }}>+40</strong> ·{" "}
                        Demies <strong className="tabular-nums" style={{ color: "#7DD3A2" }}>+75</strong> ·{" "}
                        Finaliste <strong className="tabular-nums" style={{ color: "#7DD3A2" }}>+105</strong> ·{" "}
                        Vainqueur{" "}
                        <strong className="tabular-nums" style={{ color: "#E8A628" }}>
                          +145 Elo
                        </strong>.
                      </div>
                    </div>

                    <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                      <strong
                        className="font-display"
                        style={{
                          fontSize: "16px",
                          textTransform: "uppercase",
                          color: "#E8A628",
                        }}
                      >
                        2. Paliers BAR &amp; Écart
                      </strong>
                      <div>
                        • <strong>&lt; 500 pts</strong> : goal-average seul (0 Elo).
                      </div>
                      <div>
                        • <strong>Longueur du match (courbe √)</strong> : 500 pts (<strong className="tabular-nums">K = 23</strong>) · 1000 pts (<strong className="tabular-nums">K = 32</strong>) · 1500 pts (<strong className="tabular-nums">K = 39</strong>) · 2000 pts (<strong className="tabular-nums">K = 45</strong>, plafond K = 48 au bar).
                      </div>
                      <div>
                        • <strong>Écart symétrique</strong> : ×0.92 (serrée) à ×1.12 max (écrasement), sans inflation de trophées.
                      </div>
                    </div>
                  </div>
                )}

                <div className="cl-podium-grid">
                  {slots.map((slot) => {
                    let gaColor = "#cbbeb0";
                    if (slot.netBalance > 0) {
                      gaColor = "#7ee2a8";
                    } else if (slot.netBalance < 0) {
                      gaColor = "#ff9a92";
                    }

                    return (
                      <button
                        key={slot.place}
                        type="button"
                        disabled={slot.isEmpty || slot.keyId === null}
                        className="cl-podium-col"
                        data-place={String(slot.place)}
                        data-empty={String(slot.isEmpty)}
                        onClick={() => {
                          if (slot.keyId === null) {
                            return;
                          }
                          handleSelectPodiumKey(slot.keyId);
                        }}
                      >
                        <span className="cl-podium-name">{slot.name}</span>

                        <div className="cl-podium-pedestal">
                          <span className="cl-podium-rank-pill">
                            {slot.place === 1 && <TrophyIcon size={13} />}
                            <span>#{slot.place}</span>
                          </span>

                          <div className="cl-podium-score-block">
                            <span className="cl-podium-pts tabular-nums">
                              {slot.points}
                            </span>
                            <span className="cl-podium-pts-unit">pts</span>
                          </div>

                          <span
                            className="cl-podium-ga tabular-nums"
                            style={{ color: gaColor }}
                          >
                            {!slot.isEmpty && formatSignedDiff(slot.netBalance)}
                            {slot.isEmpty && "—"}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })()}

          {/* SOUS-VUE 1A : CLASSEMENT INDIVIDUEL */}
          {seasonTab === "individual" && (
            <div
              className="card"
              style={{ padding: "0", overflow: "hidden" }}
            >
              {claimFeedback !== null && (
                <div
                  className="banner"
                  style={{
                    margin: "12px 14px 0",
                    borderColor: "var(--accent-amber)",
                  }}
                  role="status"
                >
                  <span>{claimFeedback.message}</span>
                </div>
              )}

              {clubAccount !== null && fuzzyMergeCandidates.length > 0 && (
                <div
                  style={{
                    margin: "12px 14px 0",
                    padding: "10px 12px",
                    borderRadius: "10px",
                    backgroundColor: "rgba(232, 166, 40, 0.1)",
                    border: "1px solid rgba(232, 166, 40, 0.4)",
                    display: "flex",
                    flexDirection: "column",
                    gap: "8px",
                    fontSize: "12.5px",
                  }}
                  role="region"
                  aria-label="Suggestions de fusion de profil"
                >
                  <strong style={{ color: "var(--ink-primary)" }}>
                    Ces profils ressemblent à ton compte @{clubAccount.pseudo} — c&apos;est bien toi ?
                  </strong>
                  {fuzzyMergeCandidates.map((cand) => {
                    let partnerText = "";
                    if (cand.partnerName !== null && cand.partnerName.length > 0) {
                      partnerText = ` · avec ${cand.partnerName}`;
                    }
                    return (
                      <div
                        key={cand.playerKey}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: "8px",
                          flexWrap: "wrap",
                        }}
                      >
                        <span>
                          <strong>« {cand.rawName} »</strong>{" "}
                          <span style={{ color: "var(--ink-muted)" }}>
                            ({cand.sourceLabel}
                            {partnerText})
                          </span>
                        </span>
                        <div style={{ display: "inline-flex", gap: "6px" }}>
                          <button
                            type="button"
                            className="btn btn-sm btn-primary"
                            disabled={claimBusyKey === cand.playerKey}
                            onClick={() => {
                              setClaimBusyKey(cand.playerKey);
                              setClaimFeedback(null);
                              void claimGuestProfileForConnectedAccount({
                                guestName: cand.rawName,
                                targetPseudo: clubAccount.pseudo,
                              }).then((res) => {
                                setClaimBusyKey(null);
                                setClaimFeedback(res);
                                if (res.ok) {
                                  handleDismissMergeSuggestion(cand.playerKey);
                                  refreshCasualSyncNow();
                                }
                              });
                            }}
                          >
                            {claimBusyKey === cand.playerKey && "Fusion..."}
                            {claimBusyKey !== cand.playerKey &&
                              "Oui, c'est moi · Fusionner"}
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-secondary"
                            onClick={() =>
                              handleDismissMergeSuggestion(cand.playerKey)
                            }
                          >
                            Non, pas moi
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {filteredIndividuals.length === 0 && (
                <div style={{ padding: "28px 20px", textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: "10px" }}>
                  <p
                    style={{
                      margin: 0,
                      fontSize: "14px",
                      color: "var(--ink-secondary)",
                    }}
                  >
                    {rankingPeriod === "all_time" &&
                      "Aucun joueur inscrit pour le moment. Connecte-toi en haut à droite ou lance une partie au BAR pour inaugurer le classement !"}
                    {rankingPeriod !== "all_time" &&
                      `Aucun match enregistré sur « ${getPeriodLabel(rankingPeriod, effectiveMonthKey)} » pour le moment.`}
                  </p>
                  {rankingPeriod !== "all_time" && (
                    <div style={{ display: "inline-flex", gap: "8px", flexWrap: "wrap", justifyContent: "center" }}>
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        onClick={() => setRankingPeriod("all_time")}
                      >
                        Voir Toute la vie
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-secondary"
                        onClick={() => setRankingPeriod("year_2026")}
                      >
                        Voir Archive 2026
                      </button>
                    </div>
                  )}
                </div>
              )}

              {filteredIndividuals.map((player, index) => {
                const firstToken = player.playerKey.split(" ")[0] ?? "";
                const isVerified =
                  verifiedKeySet.has(player.playerKey) ||
                  verifiedKeySet.has(firstToken);

                let rankColor = "var(--ink-muted)";
                if (player.rank === 1) {
                  rankColor = "#E8A628";
                } else if (player.rank === 2) {
                  rankColor = "var(--ink-primary)";
                } else if (player.rank === 3) {
                  rankColor = "#A64622";
                }

                let rowBorder = "1px solid var(--border-subtle)";
                if (index === filteredIndividuals.length - 1) {
                  rowBorder = "none";
                }

                const isExpanded = expandedPlayerKey === player.playerKey;
                const playerAdj =
                  periodData.adjustments.find(
                    (a) => a.playerKey === player.playerKey,
                  ) ?? null;
                const adminBonusPts = playerAdj?.bonusPoints ?? 0;

                let gaColor = "var(--ink-muted)";
                if (player.netBalance > 0) {
                  gaColor = "#2D7D4E";
                } else if (player.netBalance < 0) {
                  gaColor = "#C8342B";
                }

                let chevronTransform = "rotate(0deg)";
                if (isExpanded) {
                  chevronTransform = "rotate(180deg)";
                }

                return (
                  <div
                    key={player.playerKey}
                    className="cl-player-row"
                    data-row-key={player.playerKey}
                    data-highlighted={String(highlightedRowKey === player.playerKey)}
                    data-rank={String(player.rank)}
                    style={{
                      borderBottom: rowBorder,
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        router.push(
                          `/joueur/${encodeURIComponent(player.playerKey)}`,
                        );
                      }}
                      title={`Ouvrir le profil complet de ${player.displayName}`}
                      style={{
                        width: "100%",
                        background: "transparent",
                        border: "none",
                        textAlign: "left",
                        cursor: "pointer",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: "12px",
                        padding: "12px 14px",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "12px",
                          minWidth: 0,
                        }}
                      >
                        <span
                          className="font-display tabular-nums"
                          style={{
                            width: "26px",
                            fontSize: "22px",
                            fontWeight: 800,
                            color: rankColor,
                            textAlign: "right",
                            flexShrink: 0,
                          }}
                        >
                          {player.isPlaced && player.rank}
                          {!player.isPlaced && "—"}
                        </span>

                        <div
                          style={{
                            display: "flex",
                            flexDirection: "column",
                            minWidth: 0,
                          }}
                        >
                          <strong
                            style={{
                              fontSize: "16.5px",
                              fontWeight: 700,
                              color: "var(--ink-primary)",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {player.displayName}
                          </strong>
                          <MiniBadgesRow
                            badgeIds={resolveEquippedBadgesForPlayer(
                              equippedBadgesMap,
                              [player.playerKey, player.displayName],
                            )}
                            variant="inline"
                          />
                        </div>
                      </div>

                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "10px",
                          flexShrink: 0,
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            flexDirection: "column",
                            alignItems: "flex-end",
                            lineHeight: 1.05,
                          }}
                        >
                          <span
                            className="font-display tabular-nums"
                            style={{
                              fontSize: "23px",
                              fontWeight: 800,
                              color: "var(--ink-primary)",
                            }}
                          >
                            {player.annualPoints}
                            <span
                              style={{
                                fontSize: "11px",
                                fontWeight: 700,
                                marginLeft: "3px",
                                color: "var(--ink-muted)",
                              }}
                            >
                              pts
                            </span>
                          </span>
                          <span
                            className="tabular-nums"
                            style={{
                              fontSize: "11.5px",
                              fontWeight: 700,
                              color: gaColor,
                              marginTop: "2px",
                            }}
                          >
                            GA {formatSignedDiff(player.netBalance)}
                          </span>
                        </div>

                        <svg
                          width="15"
                          height="15"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.4"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                          style={{
                            color: "var(--ink-muted)",
                            transform: chevronTransform,
                            transition: "transform 160ms ease",
                            flexShrink: 0,
                          }}
                        >
                          <polyline points="9 6 15 12 9 18" />
                        </svg>
                      </div>
                    </button>

                    {/* FICHE DE SUIVI DETAILLEE AU CLIC (PIRE ENNEMI, MEILLEUR ALLIE, PROIE, ELO, HISTORIQUE) */}
                    {isExpanded && (
                      <div
                        style={{
                          padding: "0 14px 14px 14px",
                          display: "grid",
                          gridTemplateColumns:
                            "repeat(auto-fit, minmax(220px, 1fr))",
                          gap: "10px",
                        }}
                      >
                        <MiniBadgesRow
                          badgeIds={resolveEquippedBadgesForPlayer(
                            equippedBadgesMap,
                            [player.playerKey, player.displayName],
                          )}
                          variant="profile"
                        />

                        <div
                          style={{
                            gridColumn: "1 / -1",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: "8px",
                            flexWrap: "wrap",
                            padding: "8px 10px",
                            borderRadius: "8px",
                            backgroundColor: "var(--bg-surface-alt)",
                            fontSize: "12px",
                            color: "var(--ink-secondary)",
                          }}
                        >
                          <span>
                            {player.promoYear} · {player.department} ·{" "}
                            <strong style={{ color: "var(--ink-primary)" }}>
                              {player.gamesWon}V–{player.gamesLost}D ({player.winRatePercent}%)
                            </strong>
                          </span>
                          <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                            {!player.isPlaced && (
                              <span
                                className="badge badge-neutral"
                                style={{ fontSize: "10px", padding: "1px 6px" }}
                              >
                                Placement {player.casualGames}/{PLACEMENT_MIN_GAMES} BAR
                              </span>
                            )}
                            {isVerified && (
                              <span
                                className="badge badge-pass"
                                style={{ fontSize: "10px", padding: "1px 6px" }}
                              >
                                Compte vérifié
                              </span>
                            )}
                            {adminBonusPts < 0 && (
                              <span
                                className="badge badge-fail"
                                style={{ fontSize: "10px", padding: "1px 6px" }}
                              >
                                Malus {adminBonusPts} Elo
                              </span>
                            )}
                          </div>
                        </div>
                        <div
                          style={{
                            padding: "10px 12px",
                            borderRadius: "8px",
                            backgroundColor: "var(--bg-elevated)",
                            border: "1px solid var(--border-subtle)",
                            fontSize: "12px",
                            display: "flex",
                            flexDirection: "column",
                            gap: "5px",
                          }}
                        >
                          <strong
                            className="font-display"
                            style={{
                              fontSize: "14px",
                              textTransform: "uppercase",
                              color: "var(--ink-primary)",
                            }}
                          >
                            Suivi Rivalités &amp; Partenaire
                          </strong>
                          <div>
                            • <strong>Plus fort contre (Proie)</strong> :{" "}
                            {player.favoriteVictim !== null &&
                              `${player.favoriteVictim.name} (${player.favoriteVictim.wins} victoire(s) sur ${player.favoriteVictim.games} duel(s))`}
                            {player.favoriteVictim === null &&
                              "Aucune victoire enregistrée pour l'instant"}
                          </div>
                          <div>
                            • <strong>Pire ennemi (Bête noire)</strong> :{" "}
                            {player.nemesis !== null &&
                              `${player.nemesis.name} (${player.nemesis.losses} défaite(s) sur ${player.nemesis.games} duel(s))`}
                            {player.nemesis === null &&
                              "Invaincu (aucune défaite enregistrée)"}
                          </div>
                          <div>
                            • <strong>Meilleur allié</strong> :{" "}
                            {player.bestPartner !== null &&
                              `${player.bestPartner.name} (${player.bestPartner.wins}V / ${player.bestPartner.games} matchs ensemble)`}
                            {player.bestPartner === null &&
                              "Aucun partenaire régulier"}
                          </div>
                        </div>

                        <div
                          style={{
                            padding: "10px 12px",
                            borderRadius: "8px",
                            backgroundColor: "var(--bg-elevated)",
                            border: "1px solid var(--border-subtle)",
                            fontSize: "12px",
                            display: "flex",
                            flexDirection: "column",
                            gap: "5px",
                          }}
                        >
                          <strong
                            className="font-display"
                            style={{
                              fontSize: "14px",
                              textTransform: "uppercase",
                              color: "var(--ink-primary)",
                            }}
                          >
                            Détail Elo ({player.annualPoints} Elo)
                          </strong>
                          <div
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                            }}
                          >
                            <span>Base de départ :</span>
                            <strong className="tabular-nums">
                              {INITIAL_ELO_RATING} Elo
                            </strong>
                          </div>
                          <div
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                            }}
                          >
                            <span>
                              Tournois ({player.tournamentGames} matchs) :
                            </span>
                            <strong
                              className="tabular-nums"
                              style={{
                                color: (() => {
                                  if (player.tournamentPoints > 0) {
                                    return "#2D7D4E";
                                  }
                                  if (player.tournamentPoints < 0) {
                                    return "#C8342B";
                                  }
                                  return "var(--ink-muted)";
                                })(),
                              }}
                            >
                              {formatSignedDiff(player.tournamentPoints)} Elo
                            </strong>
                          </div>
                          <div
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                            }}
                          >
                            <span>
                              Gains au BAR ({player.casualGames} parties) :
                            </span>
                            <strong
                              className="tabular-nums"
                              style={{ color: "#2D7D4E" }}
                            >
                              +{player.casualWinPoints} Elo
                            </strong>
                          </div>
                          <div
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                            }}
                          >
                            <span>Pertes au BAR :</span>
                            <strong
                              className="tabular-nums"
                              style={{ color: "#C8342B" }}
                            >
                              -{player.casualLossPenaltyPoints} Elo
                            </strong>
                          </div>
                          {adminBonusPts !== 0 && (
                            <div
                              style={{
                                display: "flex",
                                justifyContent: "space-between",
                              }}
                            >
                              <span>Ajustement / Sanction Admin :</span>
                              <strong className="tabular-nums">
                                {formatSignedDiff(adminBonusPts)} Elo
                              </strong>
                            </div>
                          )}

                              {/* RALLIEMENT D'UN PROFIL INVITE (SANS COMPTE) VERS SON COMPTE VERIFIE */}
                          {!isVerified && clubAccount !== null && (
                            <div
                              style={{
                                marginTop: "6px",
                                paddingTop: "8px",
                                borderTop: "1px dashed var(--border-strong)",
                                display: "flex",
                                flexDirection: "column",
                                gap: "6px",
                              }}
                            >
                              <span
                                style={{
                                  fontSize: "11px",
                                  color: "var(--ink-muted)",
                                }}
                              >
                                Ce prénom n&apos;a pas encore de compte. C&apos;était
                                toi avant de créer ton compte ?
                              </span>
                              <button
                                type="button"
                                className="btn btn-sm btn-primary"
                                disabled={claimBusyKey === player.playerKey}
                                onClick={() => {
                                  setClaimBusyKey(player.playerKey);
                                  setClaimFeedback(null);
                                  void claimGuestProfileForConnectedAccount({
                                    guestName: player.displayName,
                                    targetPseudo: clubAccount.pseudo,
                                  }).then((res) => {
                                    setClaimBusyKey(null);
                                    setClaimFeedback(res);
                                    if (res.ok) {
                                      setExpandedPlayerKey(null);
                                      refreshCasualSyncNow();
                                    }
                                  });
                                }}
                              >
                                <span>
                                  {claimBusyKey === player.playerKey &&
                                    "Fusion des parties..."}
                                  {claimBusyKey !== player.playerKey &&
                                    `C'est moi · Rallier « ${player.displayName} » à @${clubAccount.pseudo}`}
                                </span>
                              </button>
                            </div>
                          )}
                        </div>

                        {/* HISTORIQUE COMPLET DES MATCHS DU JOUEUR + ELO GAGNE/PERDU + ACCORDEON DONNES */}
                        {(() => {
                          const pMatches =
                            playerMatchHistoryMap.get(player.playerKey) ?? [];
                          return (
                            <div
                              style={{
                                gridColumn: "1 / -1",
                                padding: "10px 12px",
                                borderRadius: "8px",
                                backgroundColor: "var(--bg-elevated)",
                                border: "1px solid var(--border-subtle)",
                                display: "flex",
                                flexDirection: "column",
                                gap: "8px",
                              }}
                            >
                              <div
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "space-between",
                                  gap: "8px",
                                  flexWrap: "wrap",
                                }}
                              >
                                <strong
                                  className="font-display"
                                  style={{
                                    fontSize: "14.5px",
                                    textTransform: "uppercase",
                                    color: "var(--ink-primary)",
                                  }}
                                >
                                  Historique des matchs ({pMatches.length}) · Points &amp; Elo gagnés
                                </strong>
                                <span
                                  className="tabular-nums"
                                  style={{
                                    fontSize: "11.5px",
                                    color: "var(--ink-muted)",
                                    fontWeight: 600,
                                  }}
                                >
                                  Total marqués : {player.pointsScored} pts · encaissés :{" "}
                                  {player.pointsConceded} pts
                                </span>
                              </div>

                              {pMatches.length === 0 && (
                                <span
                                  style={{
                                    fontSize: "12px",
                                    color: "var(--ink-muted)",
                                  }}
                                >
                                  Aucun match enregistré pour ce joueur pour le moment.
                                </span>
                              )}

                              {pMatches.map((m) => {
                                const accKey = `player-${player.playerKey}-${m.matchId}`;
                                const isAccOpen =
                                  expandedMatchAccordionKey === accKey;
                                const matchLabel = `${m.teamA[0]}/${m.teamA[1]} vs ${m.teamB[0]}/${m.teamB[1]}`;
                                const isStageRow =
                                  m.tournamentStageLabel !== undefined &&
                                  m.tournamentStageLabel !== null &&
                                  m.tournamentStageLabel.length > 0;
                                let deltaColor = "var(--ink-muted)";
                                let deltaText = "0 Elo";
                                if (m.countsElo) {
                                  if (m.eloDelta > 0) {
                                    deltaColor = "#2D7D4E";
                                    deltaText = `+${m.eloDelta} Elo`;
                                  } else if (m.eloDelta < 0) {
                                    deltaColor = "#C8342B";
                                    deltaText = `${m.eloDelta} Elo`;
                                  } else if (
                                    m.source === "tournament" &&
                                    !m.won
                                  ) {
                                    deltaText = "0 Elo (protégé)";
                                  }
                                } else if (m.status === "in_progress") {
                                  deltaText = "En cours";
                                } else if (m.source === "tournament") {
                                  deltaText = "Match tournoi (palier final)";
                                } else {
                                  deltaText = "Goal-avg seul";
                                }

                                let outcomeBadgeClass = "badge badge-neutral";
                                let outcomeText = "En cours";
                                if (isStageRow) {
                                  if (m.eloDelta > 0) {
                                    outcomeBadgeClass = "badge badge-pass";
                                  } else {
                                    outcomeBadgeClass = "badge badge-fail";
                                  }
                                  outcomeText = "Palier Tournoi";
                                } else if (m.status !== "in_progress") {
                                  if (m.won) {
                                    outcomeBadgeClass = "badge badge-pass";
                                    outcomeText = "Victoire";
                                  } else {
                                    outcomeBadgeClass = "badge badge-fail";
                                    outcomeText = "Défaite";
                                  }
                                }

                                return (
                                  <div
                                    key={accKey}
                                    style={{
                                      padding: "8px 10px",
                                      borderRadius: "8px",
                                      backgroundColor: "var(--bg-surface)",
                                      border: "1px solid var(--border-subtle)",
                                      display: "flex",
                                      flexDirection: "column",
                                      gap: "6px",
                                    }}
                                  >
                                    <div
                                      style={{
                                        display: "flex",
                                        alignItems: "center",
                                        justifyContent: "space-between",
                                        gap: "8px",
                                        flexWrap: "wrap",
                                      }}
                                    >
                                      <div
                                        style={{
                                          display: "flex",
                                          alignItems: "center",
                                          gap: "6px",
                                          flexWrap: "wrap",
                                          fontSize: "12px",
                                        }}
                                      >
                                        <span
                                          className={outcomeBadgeClass}
                                          style={{
                                            fontSize: "10px",
                                            padding: "1px 6px",
                                          }}
                                        >
                                          {outcomeText}
                                        </span>
                                        {isStageRow && (
                                          <>
                                            <strong>
                                              {m.tournamentStageLabel}
                                            </strong>
                                            <span
                                              className="font-display tabular-nums"
                                              style={{
                                                fontSize: "14px",
                                                fontWeight: 700,
                                                padding: "1px 7px",
                                                borderRadius: "999px",
                                                backgroundColor:
                                                  "var(--bg-elevated)",
                                              }}
                                            >
                                              {m.scoreA}V – {m.scoreB}D
                                            </span>
                                          </>
                                        )}
                                        {!isStageRow && (
                                          <>
                                            <strong>
                                              {m.teamA[0]} &amp; {m.teamA[1]}
                                            </strong>
                                            <span
                                              className="font-display tabular-nums"
                                              style={{
                                                fontSize: "16px",
                                                fontWeight: 800,
                                                padding: "1px 7px",
                                                borderRadius: "999px",
                                                backgroundColor:
                                                  "var(--bg-elevated)",
                                              }}
                                            >
                                              {m.scoreA} – {m.scoreB}
                                            </span>
                                            <strong>
                                              {m.teamB[0]} &amp; {m.teamB[1]}
                                            </strong>
                                          </>
                                        )}
                                      </div>

                                      <div
                                        style={{
                                          display: "flex",
                                          alignItems: "center",
                                          gap: "8px",
                                          flexWrap: "wrap",
                                        }}
                                      >
                                        <span
                                          className="tabular-nums"
                                          style={{
                                            fontSize: "12.5px",
                                            fontWeight: 800,
                                            color: deltaColor,
                                          }}
                                        >
                                          {deltaText}
                                        </span>
                                        {m.countsElo && (
                                          <span
                                            className="tabular-nums"
                                            style={{
                                              fontSize: "11px",
                                              color: "var(--ink-muted)",
                                            }}
                                          >
                                            ({m.eloBefore} → {m.eloAfter})
                                          </span>
                                        )}
                                      </div>
                                    </div>

                                    <div
                                      style={{
                                        display: "flex",
                                        alignItems: "center",
                                        justifyContent: "space-between",
                                        gap: "8px",
                                        flexWrap: "wrap",
                                        fontSize: "11px",
                                        color: "var(--ink-muted)",
                                      }}
                                    >
                                      <span>
                                        {formatCompactMatchDate(m.dateIso)} ·{" "}
                                        {m.locationLabel}
                                        {m.disputeStatus === "open" &&
                                          " · Signalé à l'Admin"}
                                      </span>

                                      <div
                                        style={{
                                          display: "inline-flex",
                                          gap: "6px",
                                          flexWrap: "wrap",
                                        }}
                                      >
                                        {(!isStageRow || m.deals.length > 0) && (
                                          <button
                                            type="button"
                                            className="btn btn-sm btn-secondary"
                                            style={{
                                              minHeight: "24px",
                                              padding: "0 8px",
                                              borderRadius: "999px",
                                              fontSize: "11px",
                                            }}
                                            onClick={() => {
                                              if (isAccOpen) {
                                                setExpandedMatchAccordionKey(
                                                  null,
                                                );
                                              } else {
                                                setExpandedMatchAccordionKey(
                                                  accKey,
                                                );
                                              }
                                            }}
                                          >
                                            {isAccOpen &&
                                              `▲ Masquer donnes (${m.deals.length})`}
                                            {!isAccOpen &&
                                              `▼ Suivi donnes (${m.deals.length})`}
                                          </button>
                                        )}

                                        {m.casualGameId !== null && (
                                          <button
                                            type="button"
                                            className="btn btn-sm btn-ghost-danger"
                                            style={{
                                              minHeight: "24px",
                                              padding: "0 8px",
                                              borderRadius: "999px",
                                              fontSize: "11px",
                                            }}
                                            onClick={() => {
                                              if (m.casualGameId !== null) {
                                                setReportingTarget({
                                                  gameId: m.casualGameId,
                                                  dealNumber: null,
                                                  matchLabel,
                                                });
                                                setReportReason(
                                                  CL_DISPUTE_REASONS[0] ??
                                                    "Triche / Score trafiqué",
                                                );
                                              }
                                            }}
                                          >
                                            <AlertTriangleIcon size={11} />
                                            <span>Signaler</span>
                                          </button>
                                        )}
                                      </div>
                                    </div>

                                    {isAccOpen &&
                                      renderDealsAccordionBody({
                                        deals: m.deals,
                                        casualGameId: m.casualGameId,
                                        matchLabel,
                                        disputeDealNumber: m.disputeDealNumber,
                                        disputeStatus: m.disputeStatus,
                                      })}
                                  </div>
                                );
                              })}
                            </div>
                          );
                        })()}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* SOUS-VUE 1C : VUE D'ENSEMBLE DES PRECEDENTES PARTIES JOUEES AU BAR */}
          {seasonTab === "games" && (() => {
            const q = searchQuery.trim().toLowerCase();
            const matchingGames = periodData.casualGames.filter((g) => {
              if (q.length === 0) {
                return true;
              }
              return (
                g.teamA[0].toLowerCase().includes(q) ||
                g.teamA[1].toLowerCase().includes(q) ||
                g.teamB[0].toLowerCase().includes(q) ||
                g.teamB[1].toLowerCase().includes(q) ||
                (g.createdByPseudo ?? "").toLowerCase().includes(q)
              );
            });

            let completedCount = 0;
            let totalDeals = 0;
            let highestScore = 0;
            let specialAnns = 0;

            for (const g of periodData.casualGames) {
              if (g.status === "completed") {
                completedCount += 1;
              }
              totalDeals += g.deals.length;
              if (g.scoreA > highestScore) {
                highestScore = g.scoreA;
              }
              if (g.scoreB > highestScore) {
                highestScore = g.scoreB;
              }
              for (const d of g.deals) {
                if (
                  d.specialTag === "capot" ||
                  d.specialTag === "generale" ||
                  d.specialTag === "coinche" ||
                  d.specialTag === "surcoinche"
                ) {
                  specialAnns += 1;
                }
              }
            }

            return (
              <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                {/* BANDEAU SYNTHESE GLOBALE DES PARTIES */}
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))",
                    gap: "8px",
                  }}
                >
                  <div className="card" style={{ padding: "12px 14px" }}>
                    <span style={{ fontSize: "11px", fontWeight: 700, color: "var(--ink-muted)", textTransform: "uppercase" }}>
                      Parties terminées
                    </span>
                    <div className="font-display tabular-nums" style={{ fontSize: "26px", fontWeight: 800 }}>
                      {completedCount}
                    </div>
                  </div>
                  <div className="card" style={{ padding: "12px 14px" }}>
                    <span style={{ fontSize: "11px", fontWeight: 700, color: "var(--ink-muted)", textTransform: "uppercase" }}>
                      Donnes jouées
                    </span>
                    <div className="font-display tabular-nums" style={{ fontSize: "26px", fontWeight: 800 }}>
                      {totalDeals}
                    </div>
                  </div>
                  <div className="card" style={{ padding: "12px 14px" }}>
                    <span style={{ fontSize: "11px", fontWeight: 700, color: "var(--ink-muted)", textTransform: "uppercase" }}>
                      Record score
                    </span>
                    <div className="font-display tabular-nums" style={{ fontSize: "26px", fontWeight: 800, color: "#E8A628" }}>
                      {highestScore} pts
                    </div>
                  </div>
                  <div className="card" style={{ padding: "12px 14px" }}>
                    <span style={{ fontSize: "11px", fontWeight: 700, color: "var(--ink-muted)", textTransform: "uppercase" }}>
                      Coups spéciaux
                    </span>
                    <div className="font-display tabular-nums" style={{ fontSize: "26px", fontWeight: 800, color: "#A64622" }}>
                      {specialAnns}
                    </div>
                  </div>
                </div>

                {/* LISTE DES PARTIES */}
                <div className="card" style={{ padding: "0", overflow: "hidden" }}>
                  {matchingGames.length === 0 && (
                    <div style={{ padding: "28px 20px", textAlign: "center" }}>
                      <p style={{ margin: 0, fontSize: "14px", color: "var(--ink-secondary)" }}>
                        Aucune partie jouée pour le moment. Ouvre « Ma table » pour
                        lancer la première partie au BAR !
                      </p>
                    </div>
                  )}

                  {matchingGames.map((g, idx) => {
                    const maxScore = Math.max(g.scoreA, g.scoreB);
                    const reachesFull = maxScore >= 1000;
                    const isHalfStake = maxScore >= 500 && maxScore < 1000;
                    const countsWinLoss = maxScore >= 500;
                    const winA = countsWinLoss && g.winnerSide === "team_a";
                    const winB = countsWinLoss && g.winnerSide === "team_b";
                    let borderBottom = "1px solid var(--border-subtle)";
                    if (idx === matchingGames.length - 1) {
                      borderBottom = "none";
                    }
                    let dateStr = "Aujourd'hui";
                    try {
                      const d = new Date(g.createdAt);
                      dateStr = `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")} · ${String(d.getHours()).padStart(2, "0")}h${String(d.getMinutes()).padStart(2, "0")}`;
                    } catch {
                      dateStr = "Aujourd'hui";
                    }

                    let colorA = "var(--ink-primary)";
                    if (winA) {
                      colorA = "#2D7D4E";
                    }
                    let colorB = "var(--ink-primary)";
                    if (winB) {
                      colorB = "#2D7D4E";
                    }

                    return (
                      <div
                        key={g.id}
                        style={{
                          padding: "13px 16px",
                          borderBottom,
                          display: "flex",
                          flexDirection: "column",
                          gap: "7px",
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            gap: "8px",
                            flexWrap: "wrap",
                            fontSize: "11.5px",
                            color: "var(--ink-muted)",
                          }}
                        >
                          <span>
                            {dateStr} · {g.deals.length} donne(s)
                            {g.createdByPseudo !== undefined &&
                              g.createdByPseudo !== null &&
                              ` · par ${g.createdByPseudo}`}
                          </span>
                          <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                            {g.status === "completed" && reachesFull && (
                              <span className="badge badge-pass" style={{ fontSize: "10px", padding: "1px 7px" }}>
                                Plein Elo (≥ 1000)
                              </span>
                            )}
                            {g.status === "completed" && isHalfStake && (
                              <span className="badge badge-amber" style={{ fontSize: "10px", padding: "1px 7px" }}>
                                Demi-Elo (500–999)
                              </span>
                            )}
                            {g.status === "completed" && !countsWinLoss && (
                              <span className="badge badge-neutral" style={{ fontSize: "10px", padding: "1px 7px" }}>
                                Goal-average seul (&lt; 500)
                              </span>
                            )}
                            {g.status === "in_progress" && (
                              <span className="badge badge-amber" style={{ fontSize: "10px", padding: "1px 7px" }}>
                                En cours
                              </span>
                            )}
                            {g.disputeStatus === "open" && (
                              <span className="badge badge-fail" style={{ fontSize: "10px", padding: "1px 7px" }}>
                                Signalée
                              </span>
                            )}
                          </div>
                        </div>

                        <div
                          style={{
                            display: "grid",
                            gridTemplateColumns: "1fr auto 1fr",
                            alignItems: "center",
                            gap: "10px",
                          }}
                        >
                          <strong
                            className="font-display"
                            style={{
                              fontSize: "18px",
                              textTransform: "uppercase",
                              color: colorA,
                            }}
                          >
                            {g.teamA[0]} &amp; {g.teamA[1]}
                          </strong>

                          <span
                            className="font-display tabular-nums"
                            style={{
                              fontSize: "22px",
                              fontWeight: 800,
                              padding: "3px 12px",
                              borderRadius: "999px",
                              backgroundColor: "var(--bg-elevated)",
                            }}
                          >
                            {g.scoreA} – {g.scoreB}
                          </span>

                          <strong
                            className="font-display"
                            style={{
                              fontSize: "18px",
                              textTransform: "uppercase",
                              textAlign: "right",
                              color: colorB,
                            }}
                          >
                            {g.teamB[0]} &amp; {g.teamB[1]}
                          </strong>
                        </div>

                        {(() => {
                          const accKey = `games-${g.id}`;
                          const isAccOpen = expandedMatchAccordionKey === accKey;
                          const matchLabel = `${g.teamA[0]}/${g.teamA[1]} vs ${g.teamB[0]}/${g.teamB[1]}`;
                          return (
                            <div
                              style={{
                                display: "flex",
                                flexDirection: "column",
                                gap: "6px",
                                paddingTop: "4px",
                                borderTop: "1px dashed var(--border-subtle)",
                              }}
                            >
                              <div
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "space-between",
                                  gap: "8px",
                                  flexWrap: "wrap",
                                }}
                              >
                                <button
                                  type="button"
                                  className="btn btn-sm btn-secondary"
                                  style={{
                                    minHeight: "26px",
                                    padding: "0 9px",
                                    borderRadius: "999px",
                                    fontSize: "11px",
                                  }}
                                  onClick={() => {
                                    if (isAccOpen) {
                                      setExpandedMatchAccordionKey(null);
                                    } else {
                                      setExpandedMatchAccordionKey(accKey);
                                    }
                                  }}
                                >
                                  {isAccOpen &&
                                    `▲ Masquer donnes (${g.deals.length})`}
                                  {!isAccOpen &&
                                    `▼ Suivi des donnes (${g.deals.length})`}
                                </button>

                                <button
                                  type="button"
                                  className="btn btn-sm btn-ghost-danger"
                                  style={{
                                    minHeight: "26px",
                                    padding: "0 9px",
                                    borderRadius: "999px",
                                    fontSize: "11px",
                                  }}
                                  onClick={() => {
                                    setReportingTarget({
                                      gameId: g.id,
                                      dealNumber: null,
                                      matchLabel,
                                    });
                                    setReportReason(
                                      CL_DISPUTE_REASONS[0] ??
                                        "Triche / Score trafiqué",
                                    );
                                  }}
                                >
                                  <AlertTriangleIcon size={11} />
                                  <span>Signaler</span>
                                </button>
                              </div>

                              {isAccOpen &&
                                renderDealsAccordionBody({
                                  deals: g.deals,
                                  casualGameId: g.id,
                                  matchLabel,
                                  disputeDealNumber: g.disputeDealNumber ?? null,
                                  disputeStatus: g.disputeStatus ?? null,
                                })}
                            </div>
                          );
                        })()}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}

          {/* SOUS-VUE 1B : CLASSEMENT DES MEILLEURS DUOS (ELO DUO INDEPENDANT) */}
          {seasonTab === "teams" && (
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <div
                className="card"
                style={{ padding: "0", overflow: "hidden" }}
              >
                {filteredTeams.length === 0 && (
                  <div style={{ padding: "28px 20px", textAlign: "center" }}>
                    <p
                      style={{
                        margin: 0,
                        fontSize: "14px",
                        color: "var(--ink-secondary)",
                      }}
                    >
                      Aucun duo enregistré pour le moment. Joue une partie au BAR
                      ou un tournoi pour former ton duo !
                    </p>
                  </div>
                )}

                {filteredTeams.map((team, index) => {
                  let rankColor = "var(--ink-muted)";
                  if (team.rank === 1) {
                    rankColor = "#E8A628";
                  } else if (team.rank === 2) {
                    rankColor = "var(--ink-primary)";
                  } else if (team.rank === 3) {
                    rankColor = "#A64622";
                  }

                  let rowBorder = "1px solid var(--border-subtle)";
                  if (index === filteredTeams.length - 1) {
                    rowBorder = "none";
                  }

                  let teamGaColor = "var(--ink-muted)";
                  if (team.netBalance > 0) {
                    teamGaColor = "#2D7D4E";
                  } else if (team.netBalance < 0) {
                    teamGaColor = "#C8342B";
                  }

                  const isTeamExpanded = expandedTeamKey === team.teamKey;
                  let teamChevronTransform = "rotate(0deg)";
                  if (isTeamExpanded) {
                    teamChevronTransform = "rotate(180deg)";
                  }
                  const duoMatches = duoMatchHistoryMap.get(team.teamKey) ?? [];

                  return (
                    <div
                      key={team.teamKey}
                      className="cl-player-row"
                      data-row-key={team.teamKey}
                      data-highlighted={String(highlightedRowKey === team.teamKey)}
                      data-rank={String(team.rank)}
                      style={{
                        borderBottom: rowBorder,
                      }}
                    >
                      <button
                        type="button"
                        aria-expanded={isTeamExpanded}
                        onClick={() => {
                          if (isTeamExpanded) {
                            setExpandedTeamKey(null);
                          } else {
                            setExpandedTeamKey(team.teamKey);
                          }
                        }}
                        style={{
                          width: "100%",
                          background: "transparent",
                          border: "none",
                          textAlign: "left",
                          cursor: "pointer",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: "12px",
                          padding: "12px 14px",
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "12px",
                            minWidth: 0,
                          }}
                        >
                          <span
                            className="font-display tabular-nums"
                            style={{
                              width: "26px",
                              fontSize: "22px",
                              fontWeight: 800,
                              color: rankColor,
                              textAlign: "right",
                              flexShrink: 0,
                            }}
                          >
                            {team.isPlaced && team.rank}
                            {!team.isPlaced && "—"}
                          </span>

                          <strong
                            style={{
                              fontSize: "16px",
                              fontWeight: 700,
                              color: "var(--ink-primary)",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {team.pairLabel}
                          </strong>
                        </div>

                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "10px",
                            flexShrink: 0,
                          }}
                        >
                          <div
                            style={{
                              display: "flex",
                              flexDirection: "column",
                              alignItems: "flex-end",
                              lineHeight: 1.05,
                            }}
                          >
                            <span
                              className="font-display tabular-nums"
                              style={{
                                fontSize: "23px",
                                fontWeight: 800,
                                color: "var(--ink-primary)",
                              }}
                            >
                              {team.teamPoints}
                              <span
                                style={{
                                  fontSize: "11px",
                                  fontWeight: 700,
                                  marginLeft: "3px",
                                  color: "var(--ink-muted)",
                                }}
                              >
                                pts
                              </span>
                            </span>
                            <span
                              className="tabular-nums"
                              style={{
                                fontSize: "11.5px",
                                fontWeight: 700,
                                color: teamGaColor,
                                marginTop: "2px",
                              }}
                            >
                              GA {formatSignedDiff(team.netBalance)}
                            </span>
                          </div>

                          <svg
                            width="15"
                            height="15"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.4"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                            style={{
                              color: "var(--ink-muted)",
                              transform: teamChevronTransform,
                              transition: "transform 160ms ease",
                              flexShrink: 0,
                            }}
                          >
                            <polyline points="9 6 15 12 9 18" />
                          </svg>
                        </div>
                      </button>

                      {isTeamExpanded && (
                        <div
                          style={{
                            padding: "0 14px 14px 14px",
                            display: "flex",
                            flexDirection: "column",
                            gap: "8px",
                          }}
                        >
                          <div
                            className="tabular-nums"
                            style={{
                              display: "flex",
                              gap: "10px",
                              flexWrap: "wrap",
                              padding: "8px 10px",
                              borderRadius: "8px",
                              backgroundColor: "var(--bg-elevated)",
                              border: "1px solid var(--border-subtle)",
                              fontSize: "12px",
                            }}
                          >
                            <span>
                              Victoires : <strong>{team.matchesWon}</strong>
                            </span>
                            <span>
                              Défaites : <strong>{team.matchesLost}</strong>
                            </span>
                            <span>
                              Points marqués : <strong>{team.pointsScored}</strong>
                            </span>
                            <span>
                              Points encaissés :{" "}
                              <strong>{team.pointsConceded}</strong>
                            </span>
                            <span>
                              Différence :{" "}
                              <strong>{formatSignedDiff(team.netBalance)}</strong>
                            </span>
                            <span>
                              Meilleure série :{" "}
                              <strong>{team.bestWinStreak}V</strong>
                            </span>
                          </div>

                          <div
                            style={{
                              display: "flex",
                              flexDirection: "column",
                              gap: "6px",
                            }}
                          >
                            <strong
                              className="font-display"
                              style={{
                                fontSize: "14px",
                                textTransform: "uppercase",
                              }}
                            >
                              Matchs joués ensemble ({duoMatches.length})
                            </strong>

                            {duoMatches.length === 0 && (
                              <span
                                style={{
                                  fontSize: "12px",
                                  color: "var(--ink-muted)",
                                }}
                              >
                                Aucun match enregistré pour ce duo.
                              </span>
                            )}

                            {duoMatches.map((m) => {
                              const accKey = `duo-${team.teamKey}-${m.matchId}`;
                              const isAccOpen =
                                expandedMatchAccordionKey === accKey;
                              const matchLabel = `${m.teamA[0]}/${m.teamA[1]} vs ${m.teamB[0]}/${m.teamB[1]}`;
                              const isDuoStageRow =
                                m.tournamentStageLabel !== undefined &&
                                m.tournamentStageLabel !== null &&
                                m.tournamentStageLabel.length > 0;
                              let deltaColor = "var(--ink-muted)";
                              let deltaText = "0 Elo Duo";
                              if (m.countsElo) {
                                if (m.duoEloDelta > 0) {
                                  deltaColor = "#2D7D4E";
                                  deltaText = `+${m.duoEloDelta} Elo Duo`;
                                } else if (m.duoEloDelta < 0) {
                                  deltaColor = "#C8342B";
                                  deltaText = `${m.duoEloDelta} Elo Duo`;
                                } else if (
                                  m.source === "tournament" &&
                                  !m.won
                                ) {
                                  deltaText = "0 Elo Duo (protégé)";
                                }
                              } else if (m.status === "in_progress") {
                                deltaText = "En cours";
                              } else if (m.source === "tournament") {
                                deltaText = "Match tournoi (palier final)";
                              } else {
                                deltaText = "Goal-avg seul";
                              }

                              let badgeClass = "badge badge-neutral";
                              let badgeTxt = "En cours";
                              if (isDuoStageRow) {
                                if (m.duoEloDelta > 0) {
                                  badgeClass = "badge badge-pass";
                                } else {
                                  badgeClass = "badge badge-fail";
                                }
                                badgeTxt = "Palier Tournoi";
                              } else if (m.status !== "in_progress") {
                                if (m.won) {
                                  badgeClass = "badge badge-pass";
                                  badgeTxt = "Victoire";
                                } else {
                                  badgeClass = "badge badge-fail";
                                  badgeTxt = "Défaite";
                                }
                              }

                              return (
                                <div
                                  key={accKey}
                                  style={{
                                    padding: "8px 10px",
                                    borderRadius: "8px",
                                    backgroundColor: "var(--bg-surface)",
                                    border: "1px solid var(--border-subtle)",
                                    display: "flex",
                                    flexDirection: "column",
                                    gap: "6px",
                                  }}
                                >
                                  <div
                                    style={{
                                      display: "flex",
                                      alignItems: "center",
                                      justifyContent: "space-between",
                                      gap: "8px",
                                      flexWrap: "wrap",
                                      fontSize: "12px",
                                    }}
                                  >
                                    <div
                                      style={{
                                        display: "flex",
                                        alignItems: "center",
                                        gap: "6px",
                                        flexWrap: "wrap",
                                      }}
                                    >
                                      <span
                                        className={badgeClass}
                                        style={{
                                          fontSize: "10px",
                                          padding: "1px 6px",
                                        }}
                                      >
                                        {badgeTxt}
                                      </span>
                                      {isDuoStageRow && (
                                        <>
                                          <strong>
                                            {m.tournamentStageLabel}
                                          </strong>
                                          <span
                                            className="font-display tabular-nums"
                                            style={{
                                              fontSize: "14px",
                                              fontWeight: 700,
                                              padding: "1px 7px",
                                              borderRadius: "999px",
                                              backgroundColor:
                                                "var(--bg-elevated)",
                                            }}
                                          >
                                            {m.scoreA}V – {m.scoreB}D
                                          </span>
                                        </>
                                      )}
                                      {!isDuoStageRow && (
                                        <>
                                          <strong>
                                            {m.teamA[0]} &amp; {m.teamA[1]}
                                          </strong>
                                          <span
                                            className="font-display tabular-nums"
                                            style={{
                                              fontSize: "16px",
                                              fontWeight: 800,
                                              padding: "1px 7px",
                                              borderRadius: "999px",
                                              backgroundColor:
                                                "var(--bg-elevated)",
                                            }}
                                          >
                                            {m.scoreA} – {m.scoreB}
                                          </span>
                                          <strong>
                                            {m.teamB[0]} &amp; {m.teamB[1]}
                                          </strong>
                                        </>
                                      )}
                                    </div>

                                    <div
                                      style={{
                                        display: "flex",
                                        alignItems: "center",
                                        gap: "6px",
                                      }}
                                    >
                                      <span
                                        className="tabular-nums"
                                        style={{
                                          fontSize: "12px",
                                          fontWeight: 800,
                                          color: deltaColor,
                                        }}
                                      >
                                        {deltaText}
                                      </span>
                                      {m.countsElo && (
                                        <span
                                          className="tabular-nums"
                                          style={{
                                            fontSize: "11px",
                                            color: "var(--ink-muted)",
                                          }}
                                        >
                                          ({m.duoEloBefore} → {m.duoEloAfter})
                                        </span>
                                      )}
                                    </div>
                                  </div>

                                  <div
                                    style={{
                                      display: "flex",
                                      alignItems: "center",
                                      justifyContent: "space-between",
                                      gap: "8px",
                                      flexWrap: "wrap",
                                      fontSize: "11px",
                                      color: "var(--ink-muted)",
                                    }}
                                  >
                                    <span>
                                      {formatCompactMatchDate(m.dateIso)} ·{" "}
                                      {m.locationLabel}
                                    </span>

                                    <div
                                      style={{
                                        display: "inline-flex",
                                        gap: "6px",
                                      }}
                                    >
                                      {(!isDuoStageRow || m.deals.length > 0) && (
                                        <button
                                          type="button"
                                          className="btn btn-sm btn-secondary"
                                          style={{
                                            minHeight: "24px",
                                            padding: "0 8px",
                                            borderRadius: "999px",
                                            fontSize: "11px",
                                          }}
                                          onClick={() => {
                                            if (isAccOpen) {
                                              setExpandedMatchAccordionKey(null);
                                            } else {
                                              setExpandedMatchAccordionKey(
                                                accKey,
                                              );
                                            }
                                          }}
                                        >
                                          {isAccOpen &&
                                            `▲ Masquer donnes (${m.deals.length})`}
                                          {!isAccOpen &&
                                            `▼ Suivi donnes (${m.deals.length})`}
                                        </button>
                                      )}

                                      {m.casualGameId !== null && (
                                        <button
                                          type="button"
                                          className="btn btn-sm btn-ghost-danger"
                                          style={{
                                            minHeight: "24px",
                                            padding: "0 8px",
                                            borderRadius: "999px",
                                            fontSize: "11px",
                                          }}
                                          onClick={() => {
                                            if (m.casualGameId !== null) {
                                              setReportingTarget({
                                                gameId: m.casualGameId,
                                                dealNumber: null,
                                                matchLabel,
                                              });
                                              setReportReason(
                                                CL_DISPUTE_REASONS[0] ??
                                                  "Triche / Score trafiqué",
                                              );
                                            }
                                          }}
                                        >
                                          <AlertTriangleIcon size={11} />
                                          <span>Signaler</span>
                                        </button>
                                      )}
                                    </div>
                                  </div>

                                  {isAccOpen &&
                                    renderDealsAccordionBody({
                                      deals: m.deals,
                                      casualGameId: m.casualGameId,
                                      matchLabel,
                                      disputeDealNumber: m.disputeDealNumber,
                                      disputeStatus: m.disputeStatus,
                                    })}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}

      {/* ====================================================================
          CATEGORIE 2 : TOURNOIS (EN DIRECT OU ARCHIVES MENSUELLES)
         ==================================================================== */}
      {mainCategory === "tournament" && hasAnyTournamentData && (
        <section
          aria-label="Classement du tournoi et archives"
          style={{ display: "flex", flexDirection: "column", gap: "14px" }}
        >
          {/* SELECTEUR DE TOURNOI (Direct vs Décembre / Janvier / Février...) */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "10px",
              flexWrap: "wrap",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "6px",
                flexWrap: "wrap",
              }}
            >
              {hasLiveTournament && (
                <button
                  type="button"
                  className="pool-pill-btn"
                  data-active={String(selectedTournamentId === "live")}
                  onClick={() => setSelectedTournamentId("live")}
                >
                  <span>En direct · {state.tournament.title}</span>
                </button>
              )}

              {archivedTournaments.map((arch) => (
                <button
                  key={arch.id}
                  type="button"
                  className="pool-pill-btn"
                  data-active={String(selectedTournamentId === arch.id)}
                  onClick={() => setSelectedTournamentId(arch.id)}
                >
                  <span>{arch.monthLabel}</span>
                </button>
              ))}
            </div>

            {(selectedTournamentId === "live" ||
              activeArchivedTournament !== null) && (
              <div style={{ display: "inline-flex", gap: "6px" }}>
                <button
                  type="button"
                  className="pool-pill-btn"
                  data-active={String(tournamentTab === "pools")}
                  onClick={() => setTournamentTab("pools")}
                >
                  <TableCardsIcon size={14} />
                  <span>Poules &amp; 4es</span>
                </button>
                <button
                  type="button"
                  className="pool-pill-btn"
                  data-active={String(tournamentTab === "knockout")}
                  onClick={() => setTournamentTab("knockout")}
                >
                  <SpadeSuitIcon size={14} />
                  <span>Arbre Final</span>
                </button>
                <button
                  type="button"
                  className="pool-pill-btn"
                  data-active={String(tournamentTab === "podium")}
                  onClick={() => setTournamentTab("podium")}
                >
                  <ClubSuitIcon size={14} />
                  <span>Podium &amp; Équipes</span>
                </button>
              </div>
            )}
          </div>

          {/* VAINQUEURS DU TOURNOI MIS EN AVANT TOUT EN HAUT DE LA CATEGORIE TOURNOIS */}
          {activeTournamentFinalSummary.hasWinner && (
            <div
              className="card"
              style={{
                backgroundColor: "#161210",
                color: "#F7F2E8",
                border: "2px solid #E8A628",
                padding: "16px 18px",
                display: "flex",
                flexDirection: "column",
                gap: "12px",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "10px",
                  flexWrap: "wrap",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                  <span
                    className="badge badge-amber"
                    style={{
                      backgroundColor: "#E8A628",
                      color: "#161210",
                      fontWeight: 800,
                    }}
                  >
                    <TrophyIcon size={13} />
                    <span>Vainqueurs du tournoi</span>
                  </span>
                  {activeTournamentExcludedFromAnnual && (
                    <span
                      className="badge"
                      style={{
                        backgroundColor: "rgba(247, 242, 232, 0.12)",
                        color: "#DFD4C0",
                        border: "1px solid rgba(247, 242, 232, 0.25)",
                      }}
                    >
                      Hors classement annuel
                    </span>
                  )}
                </div>

                {activeTournamentFinalSummary.scoreLabel !== null && (
                  <span
                    className="font-display tabular-nums"
                    style={{
                      fontSize: "24px",
                      fontWeight: 800,
                      color: "#E8A628",
                      letterSpacing: "0.02em",
                    }}
                  >
                    Finale : {activeTournamentFinalSummary.scoreLabel}
                  </span>
                )}
              </div>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
                  gap: "10px",
                }}
              >
                <div
                  style={{
                    padding: "12px 14px",
                    borderRadius: "10px",
                    backgroundColor: "rgba(232, 166, 40, 0.14)",
                    border: "1.5px solid #E8A628",
                  }}
                >
                  <div
                    style={{
                      fontSize: "11px",
                      fontWeight: 800,
                      textTransform: "uppercase",
                      letterSpacing: "0.06em",
                      color: "#E8A628",
                    }}
                  >
                    #1 · Champions
                  </div>
                  <div
                    className="font-display"
                    style={{
                      fontSize: "28px",
                      fontWeight: 800,
                      textTransform: "uppercase",
                      lineHeight: 1.05,
                      marginTop: "3px",
                      color: "#FFFDF8",
                    }}
                  >
                    {activeTournamentFinalSummary.winnerLabel}
                  </div>
                </div>

                <div
                  style={{
                    padding: "12px 14px",
                    borderRadius: "10px",
                    backgroundColor: "rgba(255, 253, 248, 0.06)",
                    border: "1px solid rgba(247, 242, 232, 0.18)",
                  }}
                >
                  <div
                    style={{
                      fontSize: "11px",
                      fontWeight: 800,
                      textTransform: "uppercase",
                      letterSpacing: "0.06em",
                      color: "#CBBCA8",
                    }}
                  >
                    #2 · Finalistes
                  </div>
                  <div
                    className="font-display"
                    style={{
                      fontSize: "24px",
                      fontWeight: 800,
                      textTransform: "uppercase",
                      lineHeight: 1.05,
                      marginTop: "3px",
                      color: "#F7F2E8",
                    }}
                  >
                    {activeTournamentFinalSummary.finalistLabel}
                  </div>
                </div>

                {activeTournamentFinalSummary.semifinalists.length > 0 && (
                  <div
                    style={{
                      padding: "12px 14px",
                      borderRadius: "10px",
                      backgroundColor: "rgba(255, 253, 248, 0.04)",
                      border: "1px solid rgba(247, 242, 232, 0.14)",
                    }}
                  >
                    <div
                      style={{
                        fontSize: "11px",
                        fontWeight: 800,
                        textTransform: "uppercase",
                        letterSpacing: "0.06em",
                        color: "#A64622",
                      }}
                    >
                      #3–4 · Demi-finalistes
                    </div>
                    <div
                      style={{
                        marginTop: "4px",
                        display: "flex",
                        flexDirection: "column",
                        gap: "2px",
                        fontSize: "14px",
                        fontWeight: 700,
                        color: "#F7F2E8",
                      }}
                    >
                      {activeTournamentFinalSummary.semifinalists.map((sf) => (
                        <span key={sf.teamName}>{sf.teamName}</span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* BANDEAU D'IDENTITE DU TOURNOI SELECTIONNE (AVEC SON AFFICHE) */}
          {activeArchivedTournament !== null && (
            <div
              className="card-ruled"
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "14px",
                flexWrap: "wrap",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={
                    activeArchivedTournament.posterUrl ??
                    "/assets/affiche-soiree.jpg"
                  }
                  alt={activeArchivedTournament.title}
                  width={56}
                  height={56}
                  style={{
                    borderRadius: "8px",
                    objectFit: "cover",
                    border: "1.5px solid #E8A628",
                  }}
                />
                <div>
                  <span className="eyebrow">
                    Tournoi Archivé · {activeArchivedTournament.eventDateLabel}
                  </span>
                  <h2 className="section-title" style={{ marginTop: "2px" }}>
                    {activeArchivedTournament.title}
                  </h2>
                </div>
              </div>

              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                <span className="badge badge-pass">
                  Vainqueurs : {activeArchivedTournament.winnerPairLabel}
                </span>
                <span className="badge badge-amber">
                  Finalistes : {activeArchivedTournament.finalistPairLabel}
                </span>
              </div>
            </div>
          )}

          {/* VUE POULES & MEILLEURS 4ES (DIRECT OU ARCHIVE) */}
          {tournamentTab === "pools" && (
            <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
              <div className="pool-filter-strip" role="group">
                <button
                  type="button"
                  className="pool-pill-btn"
                  data-active={String(selectedPoolNumber === 0)}
                  onClick={() => setSelectedPoolNumber(0)}
                >
                  Toutes ({displayedTournamentDataset.qualification.pools.length})
                </button>
                {displayedTournamentDataset.qualification.pools.map((pool) => (
                  <button
                    key={pool.poolNumber}
                    type="button"
                    className="pool-pill-btn"
                    data-active={String(
                      selectedPoolNumber === pool.poolNumber,
                    )}
                    onClick={() => setSelectedPoolNumber(pool.poolNumber)}
                  >
                    {pool.poolLabel}
                  </button>
                ))}
              </div>

              <div className="pools-grid">
                {visiblePools.map((pool) => {
                  const firstTable = (pool.poolNumber - 1) * 2 + 1;
                  return (
                    <article key={pool.poolNumber} className="pool-card">
                      <header className="pool-card-header">
                        <div>
                          <h2 className="pool-card-title">{pool.poolLabel}</h2>
                          <span
                            style={{
                              fontSize: "11.5px",
                              color: "var(--ink-secondary)",
                            }}
                          >
                            Tables {firstTable} &amp; {firstTable + 1}
                          </span>
                        </div>
                        <span className="badge badge-amber">
                          {pool.poolTotalPoints} pts
                        </span>
                      </header>

                      <ul className="pool-standings-list">
                        {pool.standings.map((team) => {
                          const qual =
                            displayedTournamentDataset.qualifiedLookup[
                              team.teamId
                            ];
                          const meta =
                            displayedTournamentDataset.teamMetaById[team.teamId];
                          let primaryPlayers = team.teamName;
                          if (meta !== undefined) {
                            primaryPlayers = formatPlayersPrimaryName(
                              meta.player1Name,
                              meta.player2Name,
                            );
                          }

                          let isDirect = "false";
                          let isWildcard = "false";
                          let isEliminated = "false";
                          if (qual !== undefined && qual.qualified) {
                            if (
                              qual.qualificationReason === "best_wildcards"
                            ) {
                              isWildcard = "true";
                            } else {
                              isDirect = "true";
                            }
                          } else {
                            isEliminated = "true";
                          }

                          return (
                            <li
                              key={team.teamId}
                              className="pool-standing-row"
                              data-qualified={isDirect}
                              data-wildcard={isWildcard}
                              data-eliminated={isEliminated}
                            >
                              <div className="pool-row-top">
                                <div className="pool-team-ident">
                                  <span className="pool-rank-num">
                                    {team.poolRank}
                                  </span>
                                  <span className="pool-team-name">
                                    {primaryPlayers}
                                  </span>
                                </div>
                                <span className="pool-team-pts">
                                  {team.pointsScored} pts
                                </span>
                              </div>
                              <div className="pool-row-bottom">
                                <span>
                                  {team.matchesWon}V–{team.matchesLost}D
                                </span>
                                <span>
                                  Diff {formatSignedDiff(team.pointsDiff)}
                                </span>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    </article>
                  );
                })}
              </div>
            </div>
          )}

          {/* VUE ARBRE FINAL (DIRECT OU ARCHIVE) */}
          {tournamentTab === "knockout" && (
            <div className="cl-tree-scroll">
              <div className="cl-tree-board">
                {CL_BRACKET_COLUMNS.map((col, colIdx) => {
                  const colMatches = displayedTournamentDataset.knockoutMatches
                    .filter((m) => m.phase === col.phase)
                    .sort((a, b) => a.slot - b.slot);
                  if (colMatches.length === 0) {
                    return null;
                  }
                  const isFinalCol = col.phase === "final";
                  const isLastCol = colIdx === CL_BRACKET_COLUMNS.length - 1;
                  const pairs = groupKoMatchesIntoPairs(colMatches);

                  return (
                    <div
                      key={col.phase}
                      className="cl-tree-col"
                      data-final={String(isFinalCol)}
                    >
                      <header className="cl-tree-col-head">
                        <span className="cl-tree-col-title">
                          <span>{col.label}</span>
                        </span>
                        <span className="cl-ko-target-chip">
                          {col.targetLabel}
                        </span>
                      </header>

                      <div className="cl-tree-slots">
                        {pairs.map((pair, pairIdx) => {
                          let hasFork = "false";
                          if (!isLastCol && pair.length === 2) {
                            hasFork = "true";
                          }
                          let hasStem = "false";
                          if (!isLastCol && pair.length === 1) {
                            hasStem = "true";
                          }
                          return (
                            <div
                              key={`${col.phase}-p-${pairIdx}`}
                              className="cl-tree-pair"
                              data-fork={hasFork}
                              data-stem={hasStem}
                            >
                              {pair.map((match) => {
                                let winnerA = "false";
                                let winnerB = "false";
                                if (
                                  match.winnerTeamId !== null &&
                                  match.winnerTeamId === match.teamAId
                                ) {
                                  winnerA = "true";
                                } else if (
                                  match.winnerTeamId !== null &&
                                  match.winnerTeamId === match.teamBId
                                ) {
                                  winnerB = "true";
                                }

                                return (
                                  <article
                                    key={match.id}
                                    className="cl-ko-card"
                                    data-final={String(isFinalCol)}
                                    data-status={match.status}
                                  >
                                    <div className="cl-ko-card-meta">
                                      <span>T{match.tableNumber}</span>
                                      <span>{match.targetScore} pts</span>
                                    </div>

                                    <div
                                      className="cl-ko-team-row"
                                      data-winner={winnerA}
                                    >
                                      <div className="cl-ko-team-left">
                                        <strong className="cl-ko-players">
                                          {match.teamAName}
                                        </strong>
                                      </div>
                                      <span className="cl-ko-score tabular-nums">
                                        {match.scoreTeamA}
                                      </span>
                                    </div>

                                    <div
                                      className="cl-ko-team-row"
                                      data-winner={winnerB}
                                    >
                                      <div className="cl-ko-team-left">
                                        <strong className="cl-ko-players">
                                          {match.teamBName}
                                        </strong>
                                      </div>
                                      <span className="cl-ko-score tabular-nums">
                                        {match.scoreTeamB}
                                      </span>
                                    </div>
                                  </article>
                                );
                              })}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* VUE PODIUM & EQUIPES (DIRECT OU ARCHIVE, VAINQUEURS TOUJOURS EN HAUT) */}
          {tournamentTab === "podium" && (
            <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
              {orderedTournamentStandings.length > 0 && (
                <div className="card">
                  <h3 className="section-title" style={{ marginBottom: "8px" }}>
                    Classement complet du tournoi ({orderedTournamentStandings.length} équipes)
                  </h3>
                  {orderedTournamentStandings.map((row) => {
                    let rankBadgeColor = "var(--ink-muted)";
                    if (row.rank === 1) {
                      rankBadgeColor = "#E8A628";
                    } else if (row.rank === 2) {
                      rankBadgeColor = "var(--ink-primary)";
                    } else if (row.rank <= 4) {
                      rankBadgeColor = "#A64622";
                    }
                    return (
                      <div
                        key={`${row.rank}-${row.teamId}`}
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          padding: "9px 0",
                          borderBottom: "1px solid var(--border-subtle)",
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                          <strong
                            className="font-display tabular-nums"
                            style={{
                              fontSize: "21px",
                              width: "30px",
                              color: rankBadgeColor,
                            }}
                          >
                            #{row.rank}
                          </strong>
                          <div>
                            <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                              <strong>{row.pairLabel}</strong>
                              {row.rank === 1 && (
                                <span className="badge badge-amber" style={{ fontSize: "10px", padding: "1px 6px" }}>
                                  Vainqueurs
                                </span>
                              )}
                              {row.rank === 2 && (
                                <span className="badge badge-neutral" style={{ fontSize: "10px", padding: "1px 6px" }}>
                                  Finalistes
                                </span>
                              )}
                            </div>
                            <div style={{ fontSize: "12px", color: "var(--ink-muted)" }}>
                              {row.stageLabel} · {row.matchesWon}V–{row.matchesLost}D
                            </div>
                          </div>
                        </div>
                        <strong className="font-display tabular-nums" style={{ fontSize: "22px" }}>
                          {row.pointsScored} pts
                        </strong>
                      </div>
                    );
                  })}
                </div>
              )}

              {orderedTournamentStandings.length === 0 &&
                activeArchivedTournament !== null && (
                  <div className="card">
                    <h3 className="section-title" style={{ marginBottom: "8px" }}>
                      Bilan des équipes ({activeArchivedTournament.standings.length})
                    </h3>
                    {activeArchivedTournament.standings.map((row) => (
                      <div
                        key={`${row.rank}-${row.pairLabel}`}
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          padding: "8px 0",
                          borderBottom: "1px solid var(--border-subtle)",
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                          <strong className="font-display" style={{ fontSize: "20px", width: "26px" }}>
                            #{row.rank}
                          </strong>
                          <div>
                            <strong>{row.pairLabel}</strong>
                            <div style={{ fontSize: "12px", color: "var(--ink-muted)" }}>
                              {row.stageLabel} · {row.matchesWon}V–{row.matchesLost}D
                            </div>
                          </div>
                        </div>
                        <strong className="font-display tabular-nums" style={{ fontSize: "22px" }}>
                          {row.pointsScored} pts
                        </strong>
                      </div>
                    ))}
                  </div>
                )}
            </div>
          )}
        </section>
      )}
      {/* MODALE DE SIGNALEMENT DE MATCH OU DE DONNE */}
      {reportingTarget !== null && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Signaler un match ou une donne"
          onClick={() => setReportingTarget(null)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 140,
            backgroundColor: "rgba(22, 18, 16, 0.72)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "16px",
          }}
        >
          <div
            className="card-ruled"
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "100%",
              maxWidth: "430px",
              display: "flex",
              flexDirection: "column",
              gap: "10px",
            }}
          >
            <div>
              <span className="eyebrow" style={{ color: "#C8342B" }}>
                <AlertTriangleIcon size={13} />
                <span>
                  {reportingTarget.dealNumber !== null &&
                    `Signalement · Donne #${reportingTarget.dealNumber}`}
                  {reportingTarget.dealNumber === null &&
                    "Signalement · Partie BAR"}
                </span>
              </span>
              <h2 className="section-title" style={{ marginTop: "4px" }}>
                {reportingTarget.matchLabel}
              </h2>
            </div>

            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
              {CL_DISPUTE_REASONS.map((reason) => {
                let bdr = "var(--border-subtle)";
                if (reportReason === reason) {
                  bdr = "#C8342B";
                }
                return (
                  <button
                    key={reason}
                    type="button"
                    className="btn btn-sm btn-secondary"
                    style={{
                      borderRadius: "999px",
                      fontSize: "11.5px",
                      borderColor: bdr,
                    }}
                    onClick={() => setReportReason(reason)}
                  >
                    {reason}
                  </button>
                );
              })}
            </div>

            <input
              type="text"
              className="field-input"
              placeholder="Précision pour l'Admin (ex. triche, erreur de score, joueurs concernés)..."
              value={reportNote}
              onChange={(e) => setReportNote(e.target.value)}
            />

            <div
              style={{
                display: "flex",
                justifyContent: "flex-end",
                gap: "8px",
                marginTop: "4px",
              }}
            >
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                onClick={() => setReportingTarget(null)}
              >
                Annuler
              </button>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={handleSubmitClassementDispute}
              >
                Envoyer à l&apos;Admin
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
