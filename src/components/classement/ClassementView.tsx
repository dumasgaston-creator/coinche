"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { useClubAccount } from "@/lib/auth/use-club-account";
import { normalizeComparisonKey } from "@/lib/security/sanitize";
import { downloadInstagramStoryPng } from "@/lib/classement/story-export";
import {
  buildClassementDataset,
  type ClassementFullDataset,
  type KnockoutMatchView,
  type TeamBinomeMeta,
} from "@/components/classement/tournament-data";
import {
  exportStandingsPng,
  exportTournamentCsv,
  exportTournamentPdf,
  type ExportResultFeedback,
} from "@/lib/export/exporters";
import {
  DUO_PLACEMENT_MIN_GAMES,
  INITIAL_ELO_RATING,
  PLACEMENT_MIN_GAMES,
  claimGuestProfileForConnectedAccount,
  computeCombinedAnnualLeaderboard,
  computeDuoMatchHistoryMap,
  computeEnseirbTeamLeaderboard,
  computePlayerMatchHistoryMap,
  registerOrUpdateDirectoryPlayer,
  reportCasualGameDisputeInStore,
  type EnseirbDepartment,
  type EnseirbPromoYear,
  type PlayerAnnualStandingLive,
  type PlayerMatchHistoryDeal,
} from "@/lib/casual/casual-store";
import { useCasualGamesStore } from "@/lib/casual/use-casual-store";
import {
  deriveTournamentViews,
  formatOptionalTeamNickname,
  formatPlayersPrimaryName,
  type DerivedTournamentSummary,
  type UnifiedTournamentState,
} from "@/lib/tournament/live-store";
import { useTournamentStore } from "@/lib/tournament/use-tournament-store";
import {
  AlertTriangleIcon,
  CheckIcon,
  ClubSuitIcon,
  LockIcon,
  SpadeSuitIcon,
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
    return "Coinche ×2";
  }
  if (tag === "surcoinche") {
    return "Surcoinche ×4";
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

  return {
    ...staticFallback,
    tournamentTitle: state.tournament.title,
    eventDateLabel: state.tournament.eventDateLabel,
    schoolYear: state.tournament.schoolYear,
    teamMetaById,
    qualification: summary.qualification,
    qualifiedLookup,
    knockoutMatches,
  };
}

/**
 * Vue Classement refondue :
 * - Categorie 1 (par defaut) : SAISON 2026-2027 (Individuel en premier, puis Equipes)
 * - Categorie 2 : TOURNOIS (desactivee tant qu'aucun tournoi n'est lance ni archive ; selecteur de tournois precedents)
 * - Design editorial minimaliste sans bruit visuel, exports en petites icones discretes.
 */
export function ClassementView() {
  const { state, summary, hydrated } = useTournamentStore();
  const {
    games: casualGames,
    directory: playerDirectory,
    archivedTournaments,
    adjustments,
  } = useCasualGamesStore();
  const { account: clubAccount, verifiedPseudos } = useClubAccount();

  const [mainCategory, setMainCategory] = useState<MainCategory>("season");
  const [seasonTab, setSeasonTab] = useState<SeasonSubTab>("individual");
  const [tournamentTab, setTournamentTab] = useState<TournamentSubTab>("pools");
  const [selectedTournamentId, setSelectedTournamentId] =
    useState<string>("live");

  const [searchQuery, setSearchQuery] = useState<string>("");
  const [onlyVerified, setOnlyVerified] = useState<boolean>(false);
  const [showAddPartnerDrawer, setShowAddPartnerDrawer] =
    useState<boolean>(false);
  const [partnerName, setPartnerName] = useState<string>("");
  const [partnerDept, setPartnerDept] =
    useState<EnseirbDepartment>("Informatique");
  const [partnerPromo, setPartnerPromo] = useState<EnseirbPromoYear>("2A");
  const [partnerFormTeam, setPartnerFormTeam] = useState<boolean>(true);
  const [partnerFeedback, setPartnerFeedback] = useState<string | null>(null);

  const [selectedPoolNumber, setSelectedPoolNumber] = useState<number>(0);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [exportFeedback, setExportFeedback] =
    useState<ExportResultFeedback | null>(null);
  const [expandedPlayerKey, setExpandedPlayerKey] = useState<string | null>(
    null,
  );
  const [expandedTeamKey, setExpandedTeamKey] = useState<string | null>(null);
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

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get("tab");
    const subParam = params.get("sub");
    if (tabParam === "tournament") {
      setMainCategory("tournament");
    }
    if (subParam === "bracket" || subParam === "knockout") {
      setTournamentTab("knockout");
    } else if (subParam === "pools") {
      setTournamentTab("pools");
    } else if (subParam === "podium") {
      setTournamentTab("podium");
    }
  }, []);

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

  const liveAnnualLeaderboard = useMemo(() => {
    const base = computeCombinedAnnualLeaderboard(
      casualGames,
      state,
      playerDirectory,
      archivedSnapshots,
    );
    if (adjustments.length === 0) {
      return base;
    }

    const map = new Map<string, PlayerAnnualStandingLive>();
    for (const p of base) {
      map.set(p.playerKey, { ...p });
    }

    for (const adj of adjustments) {
      const existing = map.get(adj.playerKey);
      if (existing !== undefined) {
        existing.annualPoints = Math.max(
          100,
          existing.annualPoints + adj.bonusPoints,
        );
        existing.gamesWon = Math.max(0, existing.gamesWon + adj.bonusWins);
        existing.gamesLost = Math.max(0, existing.gamesLost + adj.bonusLosses);
        existing.gamesPlayed = existing.gamesWon + existing.gamesLost;
        existing.isPlaced = existing.gamesPlayed >= PLACEMENT_MIN_GAMES;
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
      if (!a.isPlaced && b.gamesPlayed !== a.gamesPlayed) {
        return b.gamesPlayed - a.gamesPlayed;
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
  }, [state, casualGames, playerDirectory, adjustments, archivedSnapshots]);

  const liveTeamLeaderboard = useMemo(() => {
    return computeEnseirbTeamLeaderboard(
      casualGames,
      state,
      playerDirectory,
      archivedSnapshots,
    );
  }, [state, casualGames, playerDirectory, archivedSnapshots]);

  const playerMatchHistoryMap = useMemo(() => {
    return computePlayerMatchHistoryMap(casualGames, state, archivedSnapshots);
  }, [casualGames, state, archivedSnapshots]);

  const duoMatchHistoryMap = useMemo(() => {
    return computeDuoMatchHistoryMap(casualGames, state, archivedSnapshots);
  }, [casualGames, state, archivedSnapshots]);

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
    return liveAnnualLeaderboard.filter((p) => {
      if (onlyVerified) {
        const firstToken = p.playerKey.split(" ")[0] ?? "";
        const isVer =
          verifiedKeySet.has(p.playerKey) || verifiedKeySet.has(firstToken);
        if (!isVer) {
          return false;
        }
      }
      if (q.length === 0) {
        return true;
      }
      return (
        p.displayName.toLowerCase().includes(q) ||
        p.department.toLowerCase().includes(q) ||
        p.promoYear.toLowerCase().includes(q)
      );
    });
  }, [liveAnnualLeaderboard, searchQuery, onlyVerified, verifiedKeySet]);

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

  function handleQuickAddPartner(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (clubAccount === null) {
      setPartnerFeedback(
        "Connecte-toi via le bouton Connexion en haut à droite.",
      );
      return;
    }
    const clean = partnerName.trim();
    if (clean.length < 2) {
      setPartnerFeedback("Entre le prénom de ton partenaire.");
      return;
    }
    registerOrUpdateDirectoryPlayer({
      name: clean,
      department: partnerDept,
      promoYear: partnerPromo,
      playStyle: "Offensif",
      favoriteAnnouncement: "Coinche",
      addedByPseudo: clubAccount.pseudo,
    });
    setPartnerName("");
    setPartnerFeedback(`${clean} ajouté au classement !`);
  }

  function handleExportCsvIcon() {
    setIsExporting(true);
    try {
      const result = exportTournamentCsv(dataset, "all");
      setExportFeedback(result);
    } finally {
      setIsExporting(false);
    }
  }

  function handleExportPdfIcon() {
    setIsExporting(true);
    try {
      const result = exportTournamentPdf(dataset);
      setExportFeedback(result);
    } finally {
      setIsExporting(false);
    }
  }

  function handleExportStoryIcon() {
    setIsExporting(true);
    setExportFeedback(null);
    let topName = "Coinch'Eirb ENSEIRB";
    let topPts = 0;
    if (liveAnnualLeaderboard[0] !== undefined) {
      topName = liveAnnualLeaderboard[0].displayName;
      topPts = liveAnnualLeaderboard[0].annualPoints;
    }
    void downloadInstagramStoryPng({
      tournamentTitle: dataset.tournamentTitle,
      winnerNames: topName,
      winnerPhotoUrl:
        state.tournament.winnerPhotoUrl ??
        "/assets/vainqueurs/vainqueur-01.jpg",
      winnerScoreLabel: `${topPts} pts`,
      finalistNames: liveTeamLeaderboard[0]?.pairLabel ?? "ENSEIRB-MATMECA",
      totalDeals: dataset.eveningStats.totalDealsPlayed,
      capotsPassed: dataset.eveningStats.capotsPassed,
      generalesPassed: dataset.eveningStats.generalesPassed,
      coinchesPassed: dataset.eveningStats.coinchesPassed,
      topPoolTeamName: topName,
      topPoolTeamPoints: topPts,
    })
      .then((res) => {
        setExportFeedback({
          ok: true,
          format: "PNG",
          filename: res.fileName,
          message: `Story Instagram prête (${res.fileName}).`,
        });
      })
      .finally(() => setIsExporting(false));
  }

  function handleExportPngIcon() {
    setIsExporting(true);
    void exportStandingsPng(dataset)
      .then((res) => setExportFeedback(res))
      .finally(() => setIsExporting(false));
  }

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
      {/* EN-TETE EDITORIAL MINIMALISTE */}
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

          {/* 4 PETITES ICONES D'EXPORT ULTRA DISCRETES (Insta, PNG, PDF, CSV) */}
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
            }}
            aria-label="Partager ou exporter"
          >
            <button
              type="button"
              className="btn btn-sm btn-secondary"
              disabled={isExporting}
              onClick={handleExportStoryIcon}
              title="Télécharger en Story Instagram (1080×1920)"
              style={{ minHeight: "32px", padding: "0 9px", fontSize: "11.5px" }}
            >
              <span>Insta</span>
            </button>
            <button
              type="button"
              className="btn btn-sm btn-secondary"
              disabled={isExporting}
              onClick={handleExportPngIcon}
              title="Exporter l'image PNG"
              style={{ minHeight: "32px", padding: "0 9px", fontSize: "11.5px" }}
            >
              <span>PNG</span>
            </button>
            <button
              type="button"
              className="btn btn-sm btn-secondary"
              disabled={isExporting}
              onClick={handleExportPdfIcon}
              title="Télécharger le rapport PDF"
              style={{ minHeight: "32px", padding: "0 9px", fontSize: "11.5px" }}
            >
              <span>PDF</span>
            </button>
            <button
              type="button"
              className="btn btn-sm btn-secondary"
              disabled={isExporting}
              onClick={handleExportCsvIcon}
              title="Exporter le tableau CSV"
              style={{ minHeight: "32px", padding: "0 9px", fontSize: "11.5px" }}
            >
              <span>CSV</span>
            </button>
          </div>
        </div>

        {exportFeedback !== null && (
          <div className="banner banner-pass" role="status">
            <CheckIcon size={15} />
            <span>{exportFeedback.message}</span>
          </div>
        )}

        {reportStatusMsg !== null && (
          <div className="banner banner-pass" role="status">
            <CheckIcon size={15} />
            <span>{reportStatusMsg}</span>
          </div>
        )}

        {/* SWITCH PRINCIPAL : SAISON ANNUELLE vs TOURNOIS */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "10px",
            flexWrap: "wrap",
          }}
        >
          <div className="segmented" style={{ maxWidth: "420px", flex: "1 1 280px" }}>
            <button
              type="button"
              className="segmented-btn"
              data-active={String(mainCategory === "season")}
              onClick={() => setMainCategory("season")}
            >
              Saison (Annuel)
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

          {mainCategory === "season" && (
            <div style={{ display: "inline-flex", gap: "6px" }}>
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                onClick={() => setShowAddPartnerDrawer((prev) => !prev)}
              >
                <span>+ Ajouter un joueur</span>
              </button>
              <Link href="/jouer" className="btn btn-sm btn-primary">
                <span>+ Partie BAR</span>
              </Link>
            </div>
          )}
        </div>
      </header>

      {/* TIROIR COMPACT D'AJOUT DE JOUEUR / PARTENAIRE */}
      {showAddPartnerDrawer && (
        <section className="card" aria-label="Ajouter un joueur ou partenaire">
          <form
            onSubmit={handleQuickAddPartner}
            style={{
              display: "flex",
              gap: "8px",
              flexWrap: "wrap",
              alignItems: "center",
            }}
          >
            <input
              type="text"
              className="field-input"
              style={{ flex: "1 1 150px", minHeight: "38px" }}
              placeholder="Prénom ou pseudo du joueur"
              value={partnerName}
              onChange={(e) => setPartnerName(e.target.value)}
              required
            />
            <select
              className="field-input"
              style={{ width: "135px", minHeight: "38px" }}
              value={partnerDept}
              onChange={(e) =>
                setPartnerDept(e.target.value as EnseirbDepartment)
              }
            >
              <option value="Informatique">Informatique</option>
              <option value="Électronique">Électronique</option>
              <option value="Télécoms">Télécoms</option>
              <option value="Matmeca">Matmeca</option>
              <option value="RSI">RSI</option>
              <option value="ENSEIRB">ENSEIRB</option>
            </select>
            <select
              className="field-input"
              style={{ width: "86px", minHeight: "38px" }}
              value={partnerPromo}
              onChange={(e) =>
                setPartnerPromo(e.target.value as EnseirbPromoYear)
              }
            >
              <option value="1A">1A</option>
              <option value="2A">2A</option>
              <option value="3A">3A</option>
              <option value="Alumni">Alumni</option>
            </select>
            <label
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "5px",
                fontSize: "12.5px",
                cursor: "pointer",
              }}
            >
              <input
                type="checkbox"
                checked={partnerFormTeam}
                onChange={(e) => setPartnerFormTeam(e.target.checked)}
              />
              <span>Former notre duo</span>
            </label>
            <button type="submit" className="btn btn-sm btn-primary">
              Ajouter
            </button>
          </form>
          {partnerFeedback !== null && (
            <p
              style={{
                margin: "6px 0 0",
                fontSize: "12.5px",
                color: "var(--accent-terracotta)",
                fontWeight: 700,
              }}
            >
              {partnerFeedback}
            </p>
          )}
        </section>
      )}

      {/* ====================================================================
          CATEGORIE 1 : SAISON (INDIVIDUEL PAR DEFAUT, PUIS EQUIPES)
         ==================================================================== */}
      {mainCategory === "season" && (
        <section
          aria-label="Classement annuel de la saison"
          style={{ display: "flex", flexDirection: "column", gap: "12px" }}
        >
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
            <div style={{ display: "inline-flex", gap: "6px" }}>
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
                <span>Meilleurs Duos ({filteredTeams.length})</span>
              </button>

              <button
                type="button"
                className="pool-pill-btn"
                data-active={String(seasonTab === "games")}
                onClick={() => setSeasonTab("games")}
              >
                <TableCardsIcon size={14} />
                <span>Parties jouées ({casualGames.length})</span>
              </button>
            </div>

            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                flex: "1 1 240px",
                justifyContent: "flex-end",
              }}
            >
              <input
                type="search"
                className="field-input"
                style={{
                  maxWidth: "240px",
                  minHeight: "36px",
                  fontSize: "13px",
                }}
                placeholder="Rechercher un nom ou filière..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />

              {seasonTab === "individual" && (
                <button
                  type="button"
                  className="btn btn-sm btn-secondary"
                  style={{ minHeight: "36px" }}
                  onClick={() => setOnlyVerified((prev) => !prev)}
                >
                  <LockIcon size={12} />
                  <span>
                    {onlyVerified && "Vérifiés"}
                    {!onlyVerified && "Tous"}
                  </span>
                </button>
              )}
            </div>
          </div>

          {/* PODIUM VISUEL TOP 3 COINCH'EIRB + BAREME ANTI-TRICHE */}
          {(() => {
            interface PodiumSlotView {
              place: 1 | 2 | 3;
              name: string;
              subLabel: string;
              points: number;
              recordLabel: string;
              isEmpty: boolean;
            }

            let minLabel = `min. ${PLACEMENT_MIN_GAMES} parties`;
            if (seasonTab === "teams") {
              minLabel = `min. ${DUO_PLACEMENT_MIN_GAMES} matchs en duo`;
            }
            const slots: [PodiumSlotView, PodiumSlotView, PodiumSlotView] = [
              {
                place: 2,
                name: "Place à prendre",
                subLabel: `2e du classement (${minLabel})`,
                points: INITIAL_ELO_RATING,
                recordLabel: "0V – 0D",
                isEmpty: true,
              },
              {
                place: 1,
                name: "Place à prendre",
                subLabel: `Champion Coinch'Eirb (${minLabel})`,
                points: INITIAL_ELO_RATING,
                recordLabel: "0V – 0D",
                isEmpty: true,
              },
              {
                place: 3,
                name: "Place à prendre",
                subLabel: `3e du classement (${minLabel})`,
                points: INITIAL_ELO_RATING,
                recordLabel: "0V – 0D",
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
                  name: p1.displayName,
                  subLabel: `${p1.promoYear} · ${p1.department}`,
                  points: p1.annualPoints,
                  recordLabel: `${p1.gamesWon}V – ${p1.gamesLost}D (${p1.winRatePercent}%)`,
                  isEmpty: false,
                };
              }
              if (p2 !== undefined) {
                slots[0] = {
                  place: 2,
                  name: p2.displayName,
                  subLabel: `${p2.promoYear} · ${p2.department}`,
                  points: p2.annualPoints,
                  recordLabel: `${p2.gamesWon}V – ${p2.gamesLost}D (${p2.winRatePercent}%)`,
                  isEmpty: false,
                };
              }
              if (p3 !== undefined) {
                slots[2] = {
                  place: 3,
                  name: p3.displayName,
                  subLabel: `${p3.promoYear} · ${p3.department}`,
                  points: p3.annualPoints,
                  recordLabel: `${p3.gamesWon}V – ${p3.gamesLost}D (${p3.winRatePercent}%)`,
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
                  name: t1.pairLabel,
                  subLabel: t1.promotionLabel,
                  points: t1.teamPoints,
                  recordLabel: `${t1.matchesWon}V – ${t1.matchesLost}D (${t1.winRatePercent}%)`,
                  isEmpty: false,
                };
              }
              if (t2 !== undefined) {
                slots[0] = {
                  place: 2,
                  name: t2.pairLabel,
                  subLabel: t2.promotionLabel,
                  points: t2.teamPoints,
                  recordLabel: `${t2.matchesWon}V – ${t2.matchesLost}D (${t2.winRatePercent}%)`,
                  isEmpty: false,
                };
              }
              if (t3 !== undefined) {
                slots[2] = {
                  place: 3,
                  name: t3.pairLabel,
                  subLabel: t3.promotionLabel,
                  points: t3.teamPoints,
                  recordLabel: `${t3.matchesWon}V – ${t3.matchesLost}D (${t3.winRatePercent}%)`,
                  isEmpty: false,
                };
              }
            }

            return (
              <div
                className="card-ruled"
                style={{
                  padding: "16px 14px 14px",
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
                    gap: "8px",
                    flexWrap: "wrap",
                  }}
                >
                  <span className="eyebrow">
                    <TrophyIcon size={13} />
                    <span>Podium Coinch&apos;Eirb · Saison 2026-2027</span>
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    style={{ minHeight: "30px", padding: "3px 10px", fontSize: "11.5px" }}
                    onClick={() => setShowScoringRulesModal((prev) => !prev)}
                  >
                    <span>
                      {showScoringRulesModal && "Masquer le barème"}
                      {!showScoringRulesModal && "Comment sont comptés les points ?"}
                    </span>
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
                      backgroundColor: "var(--bg-elevated)",
                      border: "1px solid var(--border-strong)",
                      fontSize: "12.5px",
                    }}
                  >
                    <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                      <strong
                        className="font-display"
                        style={{
                          fontSize: "16px",
                          textTransform: "uppercase",
                          color: "#A64622",
                        }}
                      >
                        1. Système Elo 2v2 Coinche (Départ 1000) &amp; Placement
                      </strong>
                      <div>
                        • <strong>Départ à 1000 Elo (courbe adoucie coinche)</strong> : on compare la{" "}
                        <strong>moyenne Elo de ton duo</strong> à celle de tes adversaires, avec une courbe adaptée à la forte variance des cartes (chances bornées entre{" "}
                        <strong className="tabular-nums">25 % et 75 %</strong>) et des défaites allégées (
                        <strong className="tabular-nums">−25 %</strong>) pour jouer contre tout le monde sans pression.
                      </div>
                      <div>
                        • <strong>Mode placement (3 parties)</strong> : il faut au moins{" "}
                        <strong className="tabular-nums">3 parties classées</strong> (≥ 500 pts ou tournoi) pour entrer sur le Podium et obtenir un rang officiel.
                      </div>
                      <div>
                        • <strong>Tournois officiels (×2)</strong> : chaque match de tournoi a un coefficient{" "}
                        <strong className="tabular-nums" style={{ color: "#2D7D4E" }}>
                          K = 64
                        </strong>{" "}
                        et la Grande Finale{" "}
                        <strong className="tabular-nums" style={{ color: "#E8A628" }}>
                          K = 80
                        </strong>.
                      </div>
                    </div>

                    <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                      <strong
                        className="font-display"
                        style={{
                          fontSize: "16px",
                          textTransform: "uppercase",
                          color: "#A64622",
                        }}
                      >
                        2. Paliers BAR, Écart &amp; Anti-Triche
                      </strong>
                      <div>
                        • <strong>&lt; 500 pts (partie express / coupée)</strong> :{" "}
                        <strong>goal-average (+/-) seul</strong> (0 Elo, ne compte pas dans le placement).
                      </div>
                      <div>
                        • <strong>500 à 999 pts (partie courte)</strong> : demi-Elo (
                        <strong className="tabular-nums">K = 16</strong>, env. +6 à +12 en victoire / −6 en défaite à niveau égal).
                      </div>
                      <div>
                        • <strong>≥ 1000 pts (partie complète)</strong> : plein Elo (
                        <strong className="tabular-nums">K = 32</strong>, env. +12 à +24 en victoire / −12 en défaite à niveau égal).
                      </div>
                      <div>
                        • <strong>Écart de score (vainqueur uniquement) &amp; Anti-Alliance</strong> : l&apos;écart final bonifie{" "}
                        <strong>uniquement le gain du vainqueur</strong> — serrée (&lt; 100 pts){" "}
                        <strong>×0.75</strong>, nette (100–299) <strong>×1</strong>, large (300–599){" "}
                        <strong>×1.25</strong>, écrasement (600+) <strong>×1.5 max</strong>. Le perdant n&apos;est{" "}
                        <strong>jamais pénalisé par l&apos;écart</strong> (il peut coincher, monter et tout tenter à la fin sans risquer plus d&apos;Elo). Au-delà de 2 parties le même jour entre les 4 mêmes joueurs, la 3e est divisée par 2 et la 4e+ rapporte{" "}
                        <strong>0 Elo</strong> en victoire.
                      </div>
                    </div>

                    <div
                      style={{
                        gridColumn: "1 / -1",
                        display: "flex",
                        flexDirection: "column",
                        gap: "6px",
                        paddingTop: "8px",
                        borderTop: "1px dashed var(--border-strong)",
                      }}
                    >
                      <strong
                        className="font-display"
                        style={{
                          fontSize: "16px",
                          textTransform: "uppercase",
                          color: "#A64622",
                        }}
                      >
                        3. Exemples concrets (partie en 1000, K = 32)
                      </strong>
                      <div>
                        • <strong>Même niveau</strong> : Léo (1000) &amp; Emma (1000) contre Tom (1000) &amp; Lisa (1000) → 50 % chacun.
                        Gagnants{" "}
                        <strong className="tabular-nums" style={{ color: "#2D7D4E" }}>+16</strong> (nette), perdants{" "}
                        <strong className="tabular-nums" style={{ color: "#C8342B" }}>−12</strong> (fixe).
                      </div>
                      <div>
                        • <strong>Contre plus fort (+200 Elo)</strong> : ton duo a 900 de moyenne, l&apos;autre 1100 → 39 % vs 61 %.
                        Si tu gagnes (nette) :{" "}
                        <strong className="tabular-nums" style={{ color: "#2D7D4E" }}>+20</strong> (jusqu&apos;à +29 en large victoire, eux{" "}
                        <strong className="tabular-nums" style={{ color: "#C8342B" }}>−15</strong>). Si tu perds : seulement{" "}
                        <strong className="tabular-nums" style={{ color: "#C8342B" }}>−9</strong>.
                      </div>
                      <div>
                        • <strong>Contre plus faible (−200 Elo)</strong> : ton duo a 1100, l&apos;autre 900 → favori à 61 %.
                        Si tu gagnes (nette) :{" "}
                        <strong className="tabular-nums" style={{ color: "#2D7D4E" }}>+12</strong> (jusqu&apos;à +19). Si tu perds sur des mauvaises cartes :{" "}
                        <strong className="tabular-nums" style={{ color: "#C8342B" }}>−15</strong> seulement (jamais −25 ou −30, même avec 500 Elo d&apos;écart : perte plafonnée à −18).
                      </div>
                      <div>
                        • <strong>L&apos;écart ne pénalise jamais le perdant</strong> (2 duos à 1000) : gagner{" "}
                        <strong className="tabular-nums">1000 – 998</strong> →{" "}
                        <strong className="tabular-nums" style={{ color: "#2D7D4E" }}>+12</strong> /{" "}
                        <strong className="tabular-nums" style={{ color: "#C8342B" }}>−12</strong> ·{" "}
                        <strong className="tabular-nums">1000 – 800</strong> →{" "}
                        <strong className="tabular-nums" style={{ color: "#2D7D4E" }}>+16</strong> /{" "}
                        <strong className="tabular-nums" style={{ color: "#C8342B" }}>−12</strong> ·{" "}
                        <strong className="tabular-nums">1000 – 700</strong> →{" "}
                        <strong className="tabular-nums" style={{ color: "#2D7D4E" }}>+20</strong> /{" "}
                        <strong className="tabular-nums" style={{ color: "#C8342B" }}>−12</strong> ·{" "}
                        <strong className="tabular-nums">1000 – 300</strong> →{" "}
                        <strong className="tabular-nums" style={{ color: "#2D7D4E" }}>+24</strong> /{" "}
                        <strong className="tabular-nums" style={{ color: "#C8342B" }}>−12</strong>.
                      </div>
                      <div>
                        • <strong>Elo du duo</strong> = moyenne des 2 joueurs (ex. 1200 + 1000 = 1100). Partie en 500 : chiffres divisés par 2
                        (et l&apos;écart est ramené à l&apos;échelle : 150 pts d&apos;écart en 500 = 300 en 1000).
                      </div>
                      <div style={{ color: "var(--ink-muted)" }}>
                        Pendant une partie dans « Ma table », l&apos;encart{" "}
                        <strong>Enjeu Elo</strong> affiche l&apos;Elo de chaque duo, les chances de victoire, la fourchette de gain, la perte fixe et la projection sur l&apos;écart actuel.
                      </div>
                    </div>
                  </div>
                )}

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1.15fr 1fr",
                    gap: "10px",
                    alignItems: "end",
                    paddingTop: "6px",
                  }}
                >
                  {slots.map((slot) => {
                    let pedestalHeight = "96px";
                    let borderColor = "var(--border-strong)";
                    let badgeBg = "var(--bg-elevated)";
                    let badgeColor = "var(--ink-primary)";
                    let cardBg = "var(--bg-card)";

                    if (slot.place === 1) {
                      pedestalHeight = "128px";
                      borderColor = "#E8A628";
                      badgeBg = "#E8A628";
                      badgeColor = "#161210";
                      cardBg = "rgba(232, 166, 40, 0.1)";
                    } else if (slot.place === 2) {
                      pedestalHeight = "106px";
                      borderColor = "var(--ink-secondary)";
                      badgeBg = "var(--ink-primary)";
                      badgeColor = "var(--bg-card)";
                    } else if (slot.place === 3) {
                      pedestalHeight = "92px";
                      borderColor = "#A64622";
                      badgeBg = "#A64622";
                      badgeColor = "#FFFDF8";
                    }

                    let nameOpacity = 1;
                    if (slot.isEmpty) {
                      nameOpacity = 0.55;
                    }

                    return (
                      <div
                        key={slot.place}
                        style={{
                          display: "flex",
                          flexDirection: "column",
                          alignItems: "center",
                          textAlign: "center",
                          gap: "6px",
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            flexDirection: "column",
                            alignItems: "center",
                            gap: "2px",
                            opacity: nameOpacity,
                            minWidth: 0,
                            width: "100%",
                          }}
                        >
                          <span
                            className="font-display"
                            style={{
                              fontSize: "clamp(15px, 2.8vw, 19px)",
                              fontWeight: 800,
                              color: "var(--ink-primary)",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                              maxWidth: "100%",
                            }}
                          >
                            {slot.name}
                          </span>
                          <span
                            style={{
                              fontSize: "10.5px",
                              color: "var(--ink-muted)",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                              maxWidth: "100%",
                            }}
                          >
                            {slot.subLabel}
                          </span>
                        </div>

                        <div
                          style={{
                            width: "100%",
                            minHeight: pedestalHeight,
                            padding: "10px 8px",
                            borderRadius: "10px 10px 6px 6px",
                            border: `2px solid ${borderColor}`,
                            backgroundColor: cardBg,
                            display: "flex",
                            flexDirection: "column",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: "4px",
                          }}
                        >
                          <span
                            className="font-display tabular-nums"
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              justifyContent: "center",
                              gap: "4px",
                              padding: "2px 10px",
                              borderRadius: "999px",
                              backgroundColor: badgeBg,
                              color: badgeColor,
                              fontSize: "13px",
                              fontWeight: 800,
                            }}
                          >
                            {slot.place === 1 && <TrophyIcon size={12} />}
                            <span>#{slot.place}</span>
                          </span>

                          <div
                            className="font-display tabular-nums"
                            style={{
                              fontSize: "clamp(20px, 3.6vw, 26px)",
                              fontWeight: 800,
                              lineHeight: 1,
                              color: "var(--ink-primary)",
                            }}
                          >
                            {slot.points}
                            <span
                              style={{
                                fontSize: "11px",
                                fontWeight: 700,
                                marginLeft: "2px",
                                color: "var(--ink-muted)",
                              }}
                            >
                              ELO
                            </span>
                          </div>

                          <span
                            className="tabular-nums"
                            style={{
                              fontSize: "10.5px",
                              fontWeight: 700,
                              color: "var(--ink-secondary)",
                            }}
                          >
                            {slot.recordLabel}
                          </span>
                        </div>
                      </div>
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

              {filteredIndividuals.length === 0 && (
                <div style={{ padding: "28px 20px", textAlign: "center" }}>
                  <p
                    style={{
                      margin: 0,
                      fontSize: "14px",
                      color: "var(--ink-secondary)",
                    }}
                  >
                    Aucun joueur inscrit pour le moment. Connecte-toi en haut à
                    droite ou lance une partie au BAR pour inaugurer le
                    classement !
                  </p>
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
                  adjustments.find((a) => a.playerKey === player.playerKey) ??
                  null;
                const adminBonusPts = playerAdj?.bonusPoints ?? 0;

                return (
                  <div
                    key={player.playerKey}
                    style={{
                      borderBottom: rowBorder,
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (isExpanded) {
                          setExpandedPlayerKey(null);
                        } else {
                          setExpandedPlayerKey(player.playerKey);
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
                        padding: "13px 16px",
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
                            width: "28px",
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

                        <div style={{ minWidth: 0 }}>
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: "6px",
                              flexWrap: "wrap",
                            }}
                          >
                            <strong
                              style={{
                                fontSize: "16px",
                                fontWeight: 700,
                                color: "var(--ink-primary)",
                              }}
                            >
                              {player.displayName}
                            </strong>
                            {!player.isPlaced && (
                              <span
                                className="badge badge-neutral"
                                style={{ fontSize: "10px", padding: "1px 6px" }}
                              >
                                Placement {player.gamesPlayed}/{PLACEMENT_MIN_GAMES}
                              </span>
                            )}
                            {isVerified && (
                              <span
                                className="badge badge-pass"
                                style={{ fontSize: "10px", padding: "1px 6px" }}
                              >
                                Vérifié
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
                          <div
                            style={{
                              fontSize: "12px",
                              color: "var(--ink-muted)",
                              marginTop: "1px",
                            }}
                          >
                            {player.promoYear} · {player.department} ·{" "}
                            {player.gamesWon}V–{player.gamesLost}D (
                            {player.winRatePercent}%)
                          </div>

                          {/* PILLS DE SUIVI RAPIDE : PROIE / PIRE ENNEMI / ALLIE */}
                          <div
                            style={{
                              display: "flex",
                              gap: "6px",
                              flexWrap: "wrap",
                              marginTop: "5px",
                            }}
                          >
                            {player.favoriteVictim !== null && (
                              <span
                                style={{
                                  fontSize: "10.5px",
                                  fontWeight: 700,
                                  padding: "2px 7px",
                                  borderRadius: "999px",
                                  backgroundColor: "rgba(45, 125, 78, 0.12)",
                                  color: "#2D7D4E",
                                }}
                              >
                                Fort contre : {player.favoriteVictim.name} (
                                {player.favoriteVictim.wins}V)
                              </span>
                            )}
                            {player.nemesis !== null && (
                              <span
                                style={{
                                  fontSize: "10.5px",
                                  fontWeight: 700,
                                  padding: "2px 7px",
                                  borderRadius: "999px",
                                  backgroundColor: "rgba(200, 52, 43, 0.12)",
                                  color: "#C8342B",
                                }}
                              >
                                Pire ennemi : {player.nemesis.name} (
                                {player.nemesis.losses}D)
                              </span>
                            )}
                            {player.bestPartner !== null && (
                              <span
                                style={{
                                  fontSize: "10.5px",
                                  fontWeight: 700,
                                  padding: "2px 7px",
                                  borderRadius: "999px",
                                  backgroundColor: "rgba(232, 166, 40, 0.16)",
                                  color: "#A64622",
                                }}
                              >
                                Allié : {player.bestPartner.name} (
                                {player.bestPartner.wins}V)
                              </span>
                            )}
                            <span
                              style={{
                                fontSize: "10.5px",
                                fontWeight: 600,
                                color: "var(--ink-muted)",
                              }}
                            >
                              {isExpanded && "▲ Masquer suivi"}
                              {!isExpanded && "▼ Suivi & détail des points"}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div
                        style={{
                          display: "flex",
                          alignItems: "baseline",
                          gap: "10px",
                          flexShrink: 0,
                          textAlign: "right",
                        }}
                      >
                        <span
                          className="tabular-nums"
                          style={{
                            fontSize: "12px",
                            fontWeight: 600,
                            color: "var(--ink-muted)",
                          }}
                        >
                          {formatSignedDiff(player.netBalance)}
                        </span>
                        <span
                          className="font-display tabular-nums"
                          style={{
                            fontSize: "24px",
                            fontWeight: 800,
                            color: "var(--ink-primary)",
                            minWidth: "74px",
                          }}
                        >
                          {player.annualPoints}{" "}
                          <span
                            style={{
                              fontSize: "12px",
                              fontWeight: 600,
                              color: "var(--ink-muted)",
                            }}
                          >
                            Elo
                          </span>
                        </span>
                      </div>
                    </button>

                    {/* FICHE DE SUIVI DETAILLEE DU JOUEUR (RIVALITES + CALCUL EXACT DES POINTS) */}
                    {isExpanded && (
                      <div
                        style={{
                          padding: "0 16px 14px 48px",
                          display: "grid",
                          gridTemplateColumns:
                            "repeat(auto-fit, minmax(220px, 1fr))",
                          gap: "10px",
                        }}
                      >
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
                              style={{ color: "#2D7D4E" }}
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
                                let deltaColor = "var(--ink-muted)";
                                let deltaText = "0 Elo";
                                if (m.countsElo) {
                                  if (m.eloDelta > 0) {
                                    deltaColor = "#2D7D4E";
                                    deltaText = `+${m.eloDelta} Elo`;
                                  } else if (m.eloDelta < 0) {
                                    deltaColor = "#C8342B";
                                    deltaText = `${m.eloDelta} Elo`;
                                  }
                                } else if (m.status === "in_progress") {
                                  deltaText = "En cours";
                                } else {
                                  deltaText = "Goal-avg seul";
                                }

                                let outcomeBadgeClass = "badge badge-neutral";
                                let outcomeText = "En cours";
                                if (m.status !== "in_progress") {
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
                                            backgroundColor: "var(--bg-elevated)",
                                          }}
                                        >
                                          {m.scoreA} – {m.scoreB}
                                        </span>
                                        <strong>
                                          {m.teamB[0]} &amp; {m.teamB[1]}
                                        </strong>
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
            const matchingGames = casualGames.filter((g) => {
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

            for (const g of casualGames) {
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
                style={{
                  padding: "11px 14px",
                  fontSize: "12.5px",
                  color: "var(--ink-secondary)",
                  backgroundColor: "var(--bg-elevated)",
                  border: "1px solid var(--border-strong)",
                  lineHeight: 1.45,
                }}
              >
                <strong style={{ color: "var(--ink-primary)" }}>
                  Classement Elo Duo indépendant (départ 1000) :
                </strong>{" "}
                calculé exclusivement sur les matchs joués par ce binôme ensemble
                (victoires, défaites et écart de points entre duos), totalement à
                part de l&apos;Elo individuel de chacun. Classé dès{" "}
                <strong>{DUO_PLACEMENT_MIN_GAMES} matchs</strong> en duo. Clique
                sur un duo pour voir ses matchs et son évolution Elo Duo.
              </div>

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

                  const isTeamExpanded = expandedTeamKey === team.teamKey;
                  const duoMatches = duoMatchHistoryMap.get(team.teamKey) ?? [];

                  return (
                    <div
                      key={team.teamKey}
                      style={{
                        borderBottom: rowBorder,
                      }}
                    >
                      <button
                        type="button"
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
                          padding: "13px 16px",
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
                              width: "28px",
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

                          <div style={{ minWidth: 0 }}>
                            <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                gap: "6px",
                                flexWrap: "wrap",
                              }}
                            >
                              <strong
                                style={{
                                  fontSize: "16px",
                                  fontWeight: 700,
                                  color: "var(--ink-primary)",
                                }}
                              >
                                {team.pairLabel}
                              </strong>
                              {!team.isPlaced && (
                                <span
                                  className="badge badge-neutral"
                                  style={{ fontSize: "10px", padding: "1px 6px" }}
                                >
                                  Placement {team.matchesPlayed}/{DUO_PLACEMENT_MIN_GAMES}
                                </span>
                              )}
                              {team.teamNickname !== null && (
                                <span
                                  style={{
                                    fontSize: "12px",
                                    color: "var(--accent-terracotta)",
                                    fontWeight: 600,
                                  }}
                                >
                                  « {team.teamNickname} »
                                </span>
                              )}
                            </div>
                            <div
                              style={{
                                fontSize: "12px",
                                color: "var(--ink-muted)",
                                marginTop: "2px",
                              }}
                            >
                              <strong style={{ color: "var(--ink-primary)" }}>
                                {team.matchesWon}V–{team.matchesLost}D
                              </strong>{" "}
                              ({team.winRatePercent}%) · Diff{" "}
                              <strong className="tabular-nums">
                                {formatSignedDiff(team.netBalance)} pts
                              </strong>{" "}
                              ·{" "}
                              <span>
                                {isTeamExpanded && "▲ Masquer matchs"}
                                {!isTeamExpanded && "▼ Matchs & Elo Duo"}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div
                          style={{
                            display: "flex",
                            alignItems: "baseline",
                            gap: "10px",
                            flexShrink: 0,
                            textAlign: "right",
                          }}
                        >
                          <span
                            className="font-display tabular-nums"
                            style={{
                              fontSize: "24px",
                              fontWeight: 800,
                              color: "var(--ink-primary)",
                              minWidth: "82px",
                            }}
                          >
                            {team.teamPoints}{" "}
                            <span
                              style={{
                                fontSize: "11px",
                                fontWeight: 700,
                                color: "var(--ink-muted)",
                              }}
                            >
                              Elo Duo
                            </span>
                          </span>
                        </div>
                      </button>

                      {isTeamExpanded && (
                        <div
                          style={{
                            padding: "0 16px 14px 48px",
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
                              let deltaColor = "var(--ink-muted)";
                              let deltaText = "0 Elo Duo";
                              if (m.countsElo) {
                                if (m.duoEloDelta > 0) {
                                  deltaColor = "#2D7D4E";
                                  deltaText = `+${m.duoEloDelta} Elo Duo`;
                                } else if (m.duoEloDelta < 0) {
                                  deltaColor = "#C8342B";
                                  deltaText = `${m.duoEloDelta} Elo Duo`;
                                }
                              } else if (m.status === "in_progress") {
                                deltaText = "En cours";
                              } else {
                                deltaText = "Goal-avg seul";
                              }

                              let badgeClass = "badge badge-neutral";
                              let badgeTxt = "En cours";
                              if (m.status !== "in_progress") {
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
                                          backgroundColor: "var(--bg-elevated)",
                                        }}
                                      >
                                        {m.scoreA} – {m.scoreB}
                                      </span>
                                      <strong>
                                        {m.teamB[0]} &amp; {m.teamB[1]}
                                      </strong>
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
                                            setExpandedMatchAccordionKey(accKey);
                                          }
                                        }}
                                      >
                                        {isAccOpen &&
                                          `▲ Masquer donnes (${m.deals.length})`}
                                        {!isAccOpen &&
                                          `▼ Suivi donnes (${m.deals.length})`}
                                      </button>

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

          {/* VUE PODIUM & EQUIPES (DIRECT OU ARCHIVE) */}
          {tournamentTab === "podium" && (
            <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
              {activeArchivedTournament !== null && (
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

              {activeArchivedTournament === null && (
                <div className="podium-grid">
                  <article className="card-ruled">
                    <span className="eyebrow">1re Place · Finale 1000 pts</span>
                    <h2 className="section-title" style={{ marginTop: "6px" }}>
                      {displayedTournamentDataset.eveningStats.podium.winner.teamName}
                    </h2>
                    <p style={{ margin: "4px 0", fontSize: "13px" }}>
                      {displayedTournamentDataset.eveningStats.podium.winner.finalScore} ·{" "}
                      {displayedTournamentDataset.eveningStats.podium.winner.totalEveningPoints} pts
                    </p>
                  </article>

                  <article className="card">
                    <span className="eyebrow">Finaliste · 2e Place</span>
                    <h2 className="section-title" style={{ marginTop: "6px" }}>
                      {displayedTournamentDataset.eveningStats.podium.finalist.teamName}
                    </h2>
                    <p style={{ margin: "4px 0", fontSize: "13px" }}>
                      {displayedTournamentDataset.eveningStats.podium.finalist.finalScore} ·{" "}
                      {displayedTournamentDataset.eveningStats.podium.finalist.totalEveningPoints}{" "}
                      pts
                    </p>
                  </article>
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
