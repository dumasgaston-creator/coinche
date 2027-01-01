import {
  computeCombinedAnnualLeaderboard,
  computeEnseirbTeamLeaderboard,
  computePlayerMatchHistoryMap,
  type CasualGameRecord,
  type PlayerAnnualStandingLive,
  type PlayerMatchHistoryEntry,
  type TeamAnnualStandingLive,
} from "@/lib/casual/casual-store";
import {
  extractCasualGameDate,
  extractTournamentDate,
  filterSeasonDataByPeriod,
  formatFrenchMonthShort,
  formatYearMonthKey,
} from "@/lib/casual/period-filter";
import { resolveCanonicalPlayerName } from "@/lib/casual/player-aliases";
import type {
  AdminPlayerAdjustmentRecord,
  ArchivedTournamentRecord,
} from "@/lib/casual/season-persistence";
import { normalizeComparisonKey } from "@/lib/security/sanitize";
import type { UnifiedTournamentState } from "@/lib/tournament/live-store-types";
import { SANTA_COINCHE_ARCHIVED_TOURNAMENT } from "@/lib/tournament/santa-coinche-archive";

export interface Recap2026ClubStats {
  totalMatches: number;
  barMatches: number;
  tournamentMatches: number;
  totalDeals: number;
  uniquePlayers: number;
  capotsCount: number;
  generalesCount: number;
  coinchesCount: number;
  parlantesCount: number;
}

export interface Recap2026TournamentSummary {
  id: string;
  title: string;
  monthLabel: string;
  winnerPairLabel: string;
  finalistPairLabel: string;
  totalTeams: number;
  totalDealsPlayed: number;
  winnerPhotoUrl: string;
}

export interface Recap2026Records {
  highestScoreMatch: {
    score: number;
    winnersLabel: string;
    scoreLine: string;
    dateLabel: string;
  } | null;
  mostActivePlayer: {
    displayName: string;
    playerKey: string;
    gamesPlayed: number;
  } | null;
  bestWinRatePlayer: {
    displayName: string;
    playerKey: string;
    winRatePercent: number;
    gamesPlayed: number;
  } | null;
  longestStreakPlayer: {
    displayName: string;
    playerKey: string;
    streak: number;
  } | null;
  bestNetBalancePlayer: {
    displayName: string;
    playerKey: string;
    netBalance: number;
  } | null;
  mostSpecialsPlayer: {
    displayName: string;
    playerKey: string;
    totalSpecials: number;
    detail: string;
  } | null;
}

export interface Recap2026MonthPoint {
  monthKey: string;
  monthShortLabel: string;
  matchesCount: number;
  leaderName: string | null;
}

export interface Recap2026Dataset {
  clubStats: Recap2026ClubStats;
  standings2026: PlayerAnnualStandingLive[];
  topPlayers: PlayerAnnualStandingLive[];
  topDuos: TeamAnnualStandingLive[];
  tournaments2026: Recap2026TournamentSummary[];
  records: Recap2026Records;
  monthlyActivity: Recap2026MonthPoint[];
  historyMap: Map<string, PlayerMatchHistoryEntry[]>;
}

export interface PersonalRecap2026 {
  player: PlayerAnnualStandingLive;
  rankDisplay: string;
  bestStreak: number;
  bestGainDelta: number;
  tournamentStageLabel: string | null;
  bestDuoLabel: string | null;
  bestDuoElo: number | null;
  archetypeTitle: string;
  archetypeSubtitle: string;
}

function formatCompactDate(dt: Date | null): string {
  if (dt === null) {
    return "2026";
  }
  const dd = String(dt.getDate()).padStart(2, "0");
  const mm = String(dt.getMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}/2026`;
}

function resolveBestStreakFromHistory(
  entries: readonly PlayerMatchHistoryEntry[],
): number {
  const chrono = [...entries].reverse();
  let cur = 0;
  let best = 0;
  for (const m of chrono) {
    if (
      m.tournamentStageLabel !== undefined &&
      m.tournamentStageLabel !== null &&
      m.tournamentStageLabel.length > 0
    ) {
      continue;
    }
    if (m.status !== "completed" && m.status !== "forfeit") {
      continue;
    }
    if (m.won) {
      cur += 1;
      if (cur > best) {
        best = cur;
      }
    } else {
      cur = 0;
    }
  }
  return best;
}

function resolveArchetype2026(
  player: PlayerAnnualStandingLive,
  bestStreak: number,
): { title: string; subtitle: string } {
  if (player.generalesCount > 0) {
    return {
      title: "Roi de la Générale",
      subtitle: "Aucune peur des grands contrats à 500 pts en 2026.",
    };
  }
  if (bestStreak >= 6) {
    return {
      title: "Machine à Séries",
      subtitle: `${bestStreak} victoires d'affilée : intouchable autour du tapis.`,
    };
  }
  if (player.capotsCount >= 3) {
    return {
      title: "Prédateur du Capot",
      subtitle: "Quand tu prends, tu ramasses les 8 plis.",
    };
  }
  if (player.coinchesCount >= 4) {
    return {
      title: "Sniper de Coinche",
      subtitle: "Tu adores punir les annonces trop ambitieuses.",
    };
  }
  if (player.tournamentPoints >= 75) {
    return {
      title: "Patron de Tournoi",
      subtitle: "Tu réponds présent quand la pression monte au BAR.",
    };
  }
  if (player.winRatePercent >= 65 && player.gamesPlayed >= 5) {
    return {
      title: "Valeur Sûre",
      subtitle: "Solide, régulier, difficile à renverser.",
    };
  }
  return {
    title: "Pilier du BAR",
    subtitle: "Présent en 2026, prêt à faire tomber le classement 2027.",
  };
}

export function buildRecap2026Dataset(params: {
  casualGames: readonly CasualGameRecord[];
  activeTournament: UnifiedTournamentState;
  archivedTournaments: readonly ArchivedTournamentRecord[];
  adjustments?: readonly AdminPlayerAdjustmentRecord[];
  playerAliases?: Readonly<Record<string, string>>;
}): Recap2026Dataset {
  const allArchives = [...params.archivedTournaments];
  const hasSanta = allArchives.some(
    (arch) =>
      arch.id === SANTA_COINCHE_ARCHIVED_TOURNAMENT.id ||
      arch.title.toLowerCase().includes("santa coinche"),
  );
  if (!hasSanta) {
    allArchives.push(SANTA_COINCHE_ARCHIVED_TOURNAMENT);
  }

  const archivedSnapshots: UnifiedTournamentState[] = [];
  for (const arch of allArchives) {
    if (arch.snapshotState !== undefined && arch.snapshotState !== null) {
      archivedSnapshots.push(arch.snapshotState);
    }
  }

  const filtered = filterSeasonDataByPeriod({
    casualGames: params.casualGames,
    activeTournament: params.activeTournament,
    archivedSnapshots,
    directory: [],
    adjustments: params.adjustments ?? [],
    period: "year_2026",
  });

  const standingsAll = computeCombinedAnnualLeaderboard(
    filtered.casualGames,
    filtered.activeTournament,
    [],
    filtered.archivedSnapshots,
    params.playerAliases,
  );
  const standings2026 = standingsAll.filter((p) => p.gamesPlayed > 0);
  const topPlayers = standings2026.slice(0, 10);

  const duosAll = computeEnseirbTeamLeaderboard(
    filtered.casualGames,
    filtered.activeTournament,
    [],
    filtered.archivedSnapshots,
    params.playerAliases,
  );
  const topDuos = duosAll.filter((d) => d.matchesPlayed > 0).slice(0, 5);

  const historyMap = computePlayerMatchHistoryMap(
    filtered.casualGames,
    filtered.activeTournament,
    filtered.archivedSnapshots,
    params.playerAliases,
  );

  // Comptage stats club 2026 + record plus gros score + activite mensuelle
  let barMatches = 0;
  let tournamentMatches = 0;
  let totalDeals = 0;
  let capotsCount = 0;
  let generalesCount = 0;
  let coinchesCount = 0;
  let parlantesCount = 0;
  let highestScoreMatch: Recap2026Records["highestScoreMatch"] = null;

  const monthMatchCounts = new Map<string, number>();
  const monthPlayerWins = new Map<string, Map<string, { name: string; score: number }>>();

  const recordMonthWin = (
    ymKey: string,
    winnerNames: readonly string[],
    loserNames: readonly string[],
  ) => {
    let board = monthPlayerWins.get(ymKey);
    if (board === undefined) {
      board = new Map<string, { name: string; score: number }>();
      monthPlayerWins.set(ymKey, board);
    }
    for (const raw of winnerNames) {
      const canon = resolveCanonicalPlayerName(raw, params.playerAliases);
      const key = normalizeComparisonKey(canon);
      if (key.length > 0) {
        const prev = board.get(key);
        if (prev === undefined) {
          board.set(key, { name: canon, score: 3 });
        } else {
          prev.score += 3;
        }
      }
    }
    for (const raw of loserNames) {
      const canon = resolveCanonicalPlayerName(raw, params.playerAliases);
      const key = normalizeComparisonKey(canon);
      if (key.length > 0) {
        const prev = board.get(key);
        if (prev === undefined) {
          board.set(key, { name: canon, score: 1 });
        } else {
          prev.score += 1;
        }
      }
    }
  };

  for (const game of filtered.casualGames) {
    if (game.status !== "completed" || game.localOnly === true) {
      continue;
    }
    barMatches += 1;
    totalDeals += game.deals.length;

    const dt = extractCasualGameDate(game);
    if (dt !== null) {
      const ymKey = formatYearMonthKey(dt);
      monthMatchCounts.set(ymKey, (monthMatchCounts.get(ymKey) ?? 0) + 1);
      if (game.winnerSide === "team_a") {
        recordMonthWin(ymKey, game.teamA, game.teamB);
      } else if (game.winnerSide === "team_b") {
        recordMonthWin(ymKey, game.teamB, game.teamA);
      }
    }

    for (const deal of game.deals) {
      if (deal.specialTag === "capot") {
        capotsCount += 1;
      } else if (deal.specialTag === "generale") {
        generalesCount += 1;
      } else if (
        deal.specialTag === "coinche" ||
        deal.specialTag === "surcoinche"
      ) {
        coinchesCount += 1;
      } else if (deal.specialTag === "parlante") {
        parlantesCount += 1;
      }
    }

    let winScore = game.scoreA;
    let loseScore = game.scoreB;
    let winnersPair: readonly string[] = game.teamA;
    if (game.scoreB > game.scoreA) {
      winScore = game.scoreB;
      loseScore = game.scoreA;
      winnersPair = game.teamB;
    }
    if (
      winScore > 0 &&
      (highestScoreMatch === null || winScore > highestScoreMatch.score)
    ) {
      const w0 = resolveCanonicalPlayerName(winnersPair[0] ?? "", params.playerAliases);
      const w1 = resolveCanonicalPlayerName(winnersPair[1] ?? "", params.playerAliases);
      highestScoreMatch = {
        score: winScore,
        winnersLabel: `${w0} & ${w1}`,
        scoreLine: `${winScore} – ${loseScore}`,
        dateLabel: formatCompactDate(dt),
      };
    }
  }

  const allTourneySnaps = [...filtered.archivedSnapshots];
  if (filtered.activeTournament.matches.length > 0) {
    allTourneySnaps.push(filtered.activeTournament);
  }
  const seenTourneyKeys = new Set<string>();
  for (const snap of allTourneySnaps) {
    const tKey = `${snap.tournament.title}::${snap.tournament.eventDate}::${snap.matches.length}`;
    if (seenTourneyKeys.has(tKey)) {
      continue;
    }
    seenTourneyKeys.add(tKey);
    const tDate = extractTournamentDate(snap);
    let tYm = "2026-12";
    if (tDate !== null) {
      tYm = formatYearMonthKey(tDate);
    }
    const teamById = new Map(snap.teams.map((t) => [t.id, t]));

    for (const match of snap.matches) {
      if (match.status !== "completed" && match.status !== "forfeit") {
        continue;
      }
      tournamentMatches += 1;
      totalDeals += match.deals.length;
      monthMatchCounts.set(tYm, (monthMatchCounts.get(tYm) ?? 0) + 1);

      for (const d of match.deals) {
        if (d.specialAnnouncement === "capot" && d.announcementOutcome === "passed") {
          capotsCount += 1;
        } else if (
          d.specialAnnouncement === "generale" &&
          d.announcementOutcome === "passed"
        ) {
          generalesCount += 1;
        } else if (
          (d.specialAnnouncement === "coinche" ||
            d.specialAnnouncement === "surcoinche") &&
          d.announcementOutcome === "passed"
        ) {
          coinchesCount += 1;
        } else if (d.parlantePenalty) {
          parlantesCount += 1;
        }
      }

      if (match.teamAId !== null && match.teamBId !== null) {
        const teamA = teamById.get(match.teamAId);
        const teamB = teamById.get(match.teamBId);
        if (teamA !== undefined && teamB !== undefined) {
          const namesA = [teamA.player1Name, teamA.player2Name];
          const namesB = [teamB.player1Name, teamB.player2Name];
          if (match.winnerTeamId === teamA.id) {
            recordMonthWin(tYm, namesA, namesB);
          } else if (match.winnerTeamId === teamB.id) {
            recordMonthWin(tYm, namesB, namesA);
          }
          if (match.status === "completed") {
            let winScore = match.scoreTeamA;
            let loseScore = match.scoreTeamB;
            let winnersNames = namesA;
            if (match.scoreTeamB > match.scoreTeamA) {
              winScore = match.scoreTeamB;
              loseScore = match.scoreTeamA;
              winnersNames = namesB;
            }
            if (
              winScore > 0 &&
              (highestScoreMatch === null || winScore > highestScoreMatch.score)
            ) {
              const w0 = resolveCanonicalPlayerName(
                winnersNames[0] ?? "",
                params.playerAliases,
              );
              const w1 = resolveCanonicalPlayerName(
                winnersNames[1] ?? "",
                params.playerAliases,
              );
              highestScoreMatch = {
                score: winScore,
                winnersLabel: `${w0} & ${w1}`,
                scoreLine: `${winScore} – ${loseScore}`,
                dateLabel: snap.tournament.title,
              };
            }
          }
        }
      }
    }
  }

  // Records individuels 2026
  let mostActivePlayer: Recap2026Records["mostActivePlayer"] = null;
  let bestWinRatePlayer: Recap2026Records["bestWinRatePlayer"] = null;
  let longestStreakPlayer: Recap2026Records["longestStreakPlayer"] = null;
  let bestNetBalancePlayer: Recap2026Records["bestNetBalancePlayer"] = null;
  let mostSpecialsPlayer: Recap2026Records["mostSpecialsPlayer"] = null;

  for (const p of standings2026) {
    if (
      mostActivePlayer === null ||
      p.gamesPlayed > mostActivePlayer.gamesPlayed
    ) {
      mostActivePlayer = {
        displayName: p.displayName,
        playerKey: p.playerKey,
        gamesPlayed: p.gamesPlayed,
      };
    }
    if (p.gamesPlayed >= 3) {
      if (
        bestWinRatePlayer === null ||
        p.winRatePercent > bestWinRatePlayer.winRatePercent ||
        (p.winRatePercent === bestWinRatePlayer.winRatePercent &&
          p.gamesPlayed > bestWinRatePlayer.gamesPlayed)
      ) {
        bestWinRatePlayer = {
          displayName: p.displayName,
          playerKey: p.playerKey,
          winRatePercent: p.winRatePercent,
          gamesPlayed: p.gamesPlayed,
        };
      }
    }
    if (
      bestNetBalancePlayer === null ||
      p.netBalance > bestNetBalancePlayer.netBalance
    ) {
      bestNetBalancePlayer = {
        displayName: p.displayName,
        playerKey: p.playerKey,
        netBalance: p.netBalance,
      };
    }
    const totalSpecials = p.capotsCount + p.generalesCount + p.coinchesCount;
    if (
      totalSpecials > 0 &&
      (mostSpecialsPlayer === null ||
        totalSpecials > mostSpecialsPlayer.totalSpecials)
    ) {
      mostSpecialsPlayer = {
        displayName: p.displayName,
        playerKey: p.playerKey,
        totalSpecials,
        detail: `${p.capotsCount} cap. · ${p.generalesCount} gén. · ${p.coinchesCount} coi.`,
      };
    }

    const hist = historyMap.get(p.playerKey) ?? [];
    const streak = resolveBestStreakFromHistory(hist);
    if (
      streak > 0 &&
      (longestStreakPlayer === null || streak > longestStreakPlayer.streak)
    ) {
      longestStreakPlayer = {
        displayName: p.displayName,
        playerKey: p.playerKey,
        streak,
      };
    }
  }

  // Tournois 2026 resumes
  const tournaments2026: Recap2026TournamentSummary[] = [];
  for (const arch of allArchives) {
    const snap = arch.snapshotState;
    if (snap !== undefined && snap !== null) {
      const dt = extractTournamentDate(snap);
      if (dt === null || dt.getFullYear() !== 2026) {
        continue;
      }
    } else if (!arch.monthLabel.includes("2026") && !arch.eventDateLabel.includes("2026")) {
      continue;
    }
    let photoUrl = "/assets/vainqueurs/vainqueur-santa-coinche.jpg";
    if (arch.snapshotState?.tournament.winnerPhotoUrl !== undefined) {
      photoUrl = arch.snapshotState.tournament.winnerPhotoUrl;
    } else if (arch.posterUrl !== undefined && arch.posterUrl.length > 0) {
      photoUrl = arch.posterUrl;
    }
    tournaments2026.push({
      id: arch.id,
      title: arch.title,
      monthLabel: arch.monthLabel,
      winnerPairLabel: arch.winnerPairLabel,
      finalistPairLabel: arch.finalistPairLabel,
      totalTeams: arch.totalTeams,
      totalDealsPlayed: arch.totalDealsPlayed,
      winnerPhotoUrl: photoUrl,
    });
  }

  // Activite mensuelle triee chronologiquement
  const monthKeys = Array.from(monthMatchCounts.keys()).sort((a, b) =>
    a.localeCompare(b),
  );
  const monthlyActivity: Recap2026MonthPoint[] = monthKeys.map((monthKey) => {
    const board = monthPlayerWins.get(monthKey);
    let leaderName: string | null = null;
    if (board !== undefined) {
      let bestScore = -1;
      for (const entry of board.values()) {
        if (entry.score > bestScore) {
          bestScore = entry.score;
          leaderName = entry.name;
        }
      }
    }
    return {
      monthKey,
      monthShortLabel: formatFrenchMonthShort(monthKey),
      matchesCount: monthMatchCounts.get(monthKey) ?? 0,
      leaderName,
    };
  });

  return {
    clubStats: {
      totalMatches: barMatches + tournamentMatches,
      barMatches,
      tournamentMatches,
      totalDeals,
      uniquePlayers: standings2026.length,
      capotsCount,
      generalesCount,
      coinchesCount,
      parlantesCount,
    },
    standings2026,
    topPlayers,
    topDuos,
    tournaments2026,
    records: {
      highestScoreMatch,
      mostActivePlayer,
      bestWinRatePlayer,
      longestStreakPlayer,
      bestNetBalancePlayer,
      mostSpecialsPlayer,
    },
    monthlyActivity,
    historyMap,
  };
}

export function buildPersonalRecap2026(
  dataset: Recap2026Dataset,
  targetPlayerKey: string,
): PersonalRecap2026 | null {
  let player: PlayerAnnualStandingLive | null = null;
  for (const row of dataset.standings2026) {
    if (row.playerKey === targetPlayerKey) {
      player = row;
      break;
    }
  }
  if (player === null) {
    return null;
  }

  const history = dataset.historyMap.get(player.playerKey) ?? [];
  const bestStreak = resolveBestStreakFromHistory(history);
  let bestGainDelta = 0;
  let tournamentStageLabel: string | null = null;
  for (const m of history) {
    if (
      m.tournamentStageLabel !== undefined &&
      m.tournamentStageLabel !== null &&
      m.tournamentStageLabel.length > 0
    ) {
      tournamentStageLabel = m.tournamentStageLabel;
    }
    if (m.countsElo && m.eloDelta > bestGainDelta) {
      bestGainDelta = m.eloDelta;
    }
  }

  let bestDuoLabel: string | null = null;
  let bestDuoElo: number | null = null;
  for (const duo of dataset.topDuos) {
    const k1 = normalizeComparisonKey(duo.player1Name);
    const k2 = normalizeComparisonKey(duo.player2Name);
    if (k1 === player.playerKey || k2 === player.playerKey) {
      bestDuoLabel = duo.pairLabel;
      bestDuoElo = duo.teamPoints;
      break;
    }
  }
  if (bestDuoLabel === null && player.bestPartner !== null) {
    bestDuoLabel = `${player.displayName} / ${player.bestPartner.name}`;
  }

  let rankDisplay = "Non classé";
  if (player.isPlaced && player.rank > 0) {
    rankDisplay = `#${player.rank} sur ${dataset.standings2026.filter((s) => s.isPlaced).length}`;
  }

  const arch = resolveArchetype2026(player, bestStreak);
  return {
    player,
    rankDisplay,
    bestStreak,
    bestGainDelta,
    tournamentStageLabel,
    bestDuoLabel,
    bestDuoElo,
    archetypeTitle: arch.title,
    archetypeSubtitle: arch.subtitle,
  };
}
