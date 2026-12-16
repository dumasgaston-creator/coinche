import type { PoolStandingSummary } from "@/lib/tournament/types";

type PoolStandingRow = PoolStandingSummary["standings"][number];
import type {
  LiveBracketMatchView,
  LiveTeamDisplayInfo,
  LiveTournamentSnapshot,
} from "@/components/live/types";
import type {
  DemoFinalVariant,
  EveningSummaryStats,
  FinalMomentPayload,
  KnockoutDuelShowcase,
  KnockoutTeamJourney,
  SemifinalsMomentPayload,
  VerdictMomentPayload,
} from "@/components/live/moments/types";

function makePoolRow(params: {
  teamId: string;
  teamName: string;
  poolNumber: number;
  poolLabel: string;
  rank: number;
  won: number;
  lost: number;
  points: number;
  conceded: number;
  poolTotal: number;
}): PoolStandingRow {
  return {
    teamId: params.teamId,
    teamName: params.teamName,
    poolNumber: params.poolNumber,
    poolLabel: params.poolLabel,
    positionInPool: params.rank,
    seedOrder: params.poolNumber * 4 + params.rank,
    isForfeit: false,
    matchesPlayed: params.won + params.lost,
    matchesWon: params.won,
    matchesLost: params.lost,
    pointsScored: params.points,
    pointsConceded: params.conceded,
    pointsDiff: params.points - params.conceded,
    poolTotalPoints: params.poolTotal,
    poolRank: params.rank,
  };
}

// 5 poules de 4 (20 equipes -> 15 directs + 1 meilleur 4e = 16 qualifies)
export function buildDemoVerdictPayload(): VerdictMomentPayload {
  const poolSpecs: Array<{
    num: number;
    label: string;
    total: number;
    rows: Array<{ id: string; players: string; nick: string; w: number; l: number; pts: number; conc: number }>;
  }> = [
    {
      num: 1,
      label: "Poule A",
      total: 2640,
      rows: [
        { id: "v-a1", players: "Léo / Martin", nick: "Atout Maître", w: 3, l: 0, pts: 1120, conc: 610 },
        { id: "v-a2", players: "Inès / Théo", nick: "Coinche Express", w: 2, l: 1, pts: 940, conc: 790 },
        { id: "v-a3", players: "Emma / Arthur", nick: "Surcoinche 180", w: 1, l: 2, pts: 780, conc: 910 },
        { id: "v-a4", players: "Chahe / Antonin", nick: "Coinche à l'Aveugle", w: 0, l: 3, pts: 670, conc: 990 },
      ],
    },
    {
      num: 2,
      label: "Poule B",
      total: 2580,
      rows: [
        { id: "v-b1", players: "Manon / Paul", nick: "Sans Atout 19", w: 3, l: 0, pts: 1090, conc: 640 },
        { id: "v-b2", players: "Nora / Romain", nick: "Roi de Cœur", w: 2, l: 1, pts: 890, conc: 760 },
        { id: "v-b3", players: "Chloé / Tom", nick: "Trèfle & Bar", w: 1, l: 2, pts: 760, conc: 880 },
        { id: "v-b4", players: "Angèle / Kamila", nick: "Les 9 d'Atout", w: 1, l: 2, pts: 730, conc: 910 },
      ],
    },
    {
      num: 3,
      label: "Poule C",
      total: 2490,
      rows: [
        { id: "v-c1", players: "Sarah / Quentin", nick: "Générale Matmeca", w: 3, l: 0, pts: 1050, conc: 670 },
        { id: "v-c2", players: "Yanis / Alice", nick: "Dix de Der", w: 2, l: 1, pts: 880, conc: 780 },
        { id: "v-c3", players: "Clara / Nathan", nick: "Valet 14", w: 1, l: 2, pts: 740, conc: 860 },
        { id: "v-c4", players: "Lucas / Enzo", nick: "Chute Royale", w: 0, l: 3, pts: 520, conc: 1010 },
      ],
    },
    {
      num: 4,
      label: "Poule D",
      total: 2790,
      rows: [
        { id: "v-d1", players: "Camille / Hugo", nick: "Tout Atout", w: 3, l: 0, pts: 1040, conc: 690 },
        { id: "v-d2", players: "Lou / Baptiste", nick: "Dame d'Atout", w: 2, l: 1, pts: 910, conc: 800 },
        { id: "v-d3", players: "Jules / Maxime", nick: "Tapis Vert", w: 1, l: 2, pts: 810, conc: 870 },
        { id: "demo-4e-d", players: "Gaston / Mathis", nick: "Capot ou Rien", w: 1, l: 2, pts: 790, conc: 840 },
      ],
    },
    {
      num: 5,
      label: "Poule E",
      total: 2410,
      rows: [
        { id: "v-e1", players: "Zoé / Hugo B.", nick: "Belote Secrète", w: 3, l: 0, pts: 1010, conc: 700 },
        { id: "v-e2", players: "Sacha / Mila", nick: "Pique & Carreau", w: 2, l: 1, pts: 860, conc: 790 },
        { id: "v-e3", players: "Robin / Jade", nick: "Dix de Der 2", w: 1, l: 2, pts: 720, conc: 890 },
        { id: "v-e4", players: "Noé / Clément", nick: "Pique-Nique", w: 0, l: 3, pts: 480, conc: 1040 },
      ],
    },
  ];

  const pools: PoolStandingSummary[] = [];
  const teamDisplayById: Record<string, LiveTeamDisplayInfo> = {};
  const qualifiedIds: string[] = [];
  const wildcardIds: string[] = ["demo-4e-d"];

  for (const spec of poolSpecs) {
    const standings: PoolStandingRow[] = spec.rows.map((r, idx) => {
      const rank = idx + 1;
      teamDisplayById[r.id] = { players: r.players, nickname: r.nick };
      if (rank <= 3 || r.id === "demo-4e-d") {
        qualifiedIds.push(r.id);
      }
      return makePoolRow({
        teamId: r.id,
        teamName: r.nick,
        poolNumber: spec.num,
        poolLabel: spec.label,
        rank,
        won: r.w,
        lost: r.l,
        points: r.pts,
        conceded: r.conc,
        poolTotal: spec.total,
      });
    });

    pools.push({
      poolNumber: spec.num,
      poolLabel: spec.label,
      poolTotalPoints: spec.total,
      standings,
    });
  }

  return {
    pools,
    qualifiedIds,
    wildcardIds,
    totalQualifiedCount: qualifiedIds.length,
    directTopRank: 3,
    wildcardRank: 4,
    teamDisplayById,
    isDemoData: true,
  };
}

export function resolveVerdictPayload(
  snapshot: LiveTournamentSnapshot,
): VerdictMomentPayload {
  if (snapshot.poolStandings.length === 0) {
    return buildDemoVerdictPayload();
  }

  const directTopRank = snapshot.directTopRank ?? 3;
  const wildcardRank = snapshot.wildcardRank ?? 4;
  const qualifiedLookup = snapshot.qualifiedLookup ?? {};
  const qualifiedIds: string[] = [];
  const wildcardIds: string[] = [];

  for (const pool of snapshot.poolStandings) {
    for (const row of pool.standings) {
      const q = qualifiedLookup[row.teamId];
      if (q !== undefined && q.qualified) {
        qualifiedIds.push(row.teamId);
        if (q.qualificationReason === "best_wildcards") {
          wildcardIds.push(row.teamId);
        }
      } else if (
        Object.keys(qualifiedLookup).length === 0 &&
        row.poolRank <= directTopRank
      ) {
        qualifiedIds.push(row.teamId);
      }
    }
  }

  return {
    pools: snapshot.poolStandings,
    qualifiedIds,
    wildcardIds,
    totalQualifiedCount: qualifiedIds.length,
    directTopRank,
    wildcardRank,
    teamDisplayById: snapshot.teamDisplayById ?? {},
    isDemoData: false,
  };
}

function buildTeamJourneyFromSnapshot(params: {
  snapshot: LiveTournamentSnapshot;
  teamId: string | null;
  fallbackName: string;
  fallbackPlayers?: string;
  fallbackNickname?: string | null;
  seed: number | null;
  roundsLabel: string;
}): KnockoutTeamJourney {
  const safeId = params.teamId ?? `unknown-${params.fallbackName}`;
  let players = params.fallbackPlayers ?? params.fallbackName;
  let nickname = params.fallbackNickname ?? null;
  const displayInfo = params.snapshot.teamDisplayById?.[safeId];
  if (displayInfo !== undefined && displayInfo.players.length > 0) {
    players = displayInfo.players;
    nickname = displayInfo.nickname;
  }

  let poolLabel = "Poules";
  let poolRankLabel = "Qualifié";
  let pointsScored = 0;

  for (const pool of params.snapshot.poolStandings) {
    for (const row of pool.standings) {
      if (row.teamId === safeId) {
        poolLabel = pool.poolLabel;
        if (row.poolRank === 1) {
          poolRankLabel = "1er de poule";
        } else {
          poolRankLabel = `${row.poolRank}e de poule`;
        }
        pointsScored = row.pointsScored;
      }
    }
  }

  // Ajoute les points marques en phase finale
  for (const bm of params.snapshot.bracketMatches) {
    if (bm.node.teamAId === safeId) {
      pointsScored += bm.scoreTeamA;
    } else if (bm.node.teamBId === safeId) {
      pointsScored += bm.scoreTeamB;
    }
  }

  return {
    teamId: safeId,
    players,
    nickname,
    seed: params.seed,
    poolLabel,
    poolRankLabel,
    pointsScored,
    roundsPassedLabel: params.roundsLabel,
  };
}

export function buildDemoSemifinalsPayload(): SemifinalsMomentPayload {
  const duels: KnockoutDuelShowcase[] = [
    {
      matchId: "demo-sf-1",
      label: "Demi-finale 1",
      targetScore: 700,
      tableNumber: 1,
      scoreTeamA: 0,
      scoreTeamB: 0,
      winnerSide: null,
      teamA: {
        teamId: "demo-seed-1",
        players: "Léo / Martin",
        nickname: "Atout Maître",
        seed: 1,
        poolLabel: "Poule A",
        poolRankLabel: "1er de poule",
        pointsScored: 2240,
        roundsPassedLabel: "8e (540) · Quart (620)",
      },
      teamB: {
        teamId: "demo-seed-4",
        players: "Camille / Hugo",
        nickname: "Tout Atout",
        seed: 4,
        poolLabel: "Poule D",
        poolRankLabel: "1er de poule",
        pointsScored: 2110,
        roundsPassedLabel: "8e (520) · Quart (610)",
      },
    },
    {
      matchId: "demo-sf-2",
      label: "Demi-finale 2",
      targetScore: 700,
      tableNumber: 2,
      scoreTeamA: 0,
      scoreTeamB: 0,
      winnerSide: null,
      teamA: {
        teamId: "demo-seed-2",
        players: "Manon / Paul",
        nickname: "Sans Atout 19",
        seed: 2,
        poolLabel: "Poule B",
        poolRankLabel: "1er de poule",
        pointsScored: 2190,
        roundsPassedLabel: "8e (560) · Quart (640)",
      },
      teamB: {
        teamId: "demo-4e-d",
        players: "Gaston / Mathis",
        nickname: "Capot ou Rien",
        seed: 16,
        poolLabel: "Poule D",
        poolRankLabel: "Repêché (4e)",
        pointsScored: 2030,
        roundsPassedLabel: "Repêché · 8e (510) · Quart (630)",
      },
    },
  ];

  return {
    duels,
    isDemoData: true,
  };
}

export function resolveSemifinalsPayload(
  snapshot: LiveTournamentSnapshot,
): SemifinalsMomentPayload {
  const realSemis = snapshot.bracketMatches
    .filter(
      (m) =>
        m.node.phase === "semifinals" &&
        m.node.teamAId !== null &&
        m.node.teamBId !== null,
    )
    .sort((a, b) => a.node.bracketSlot - b.node.bracketSlot);

  if (realSemis.length === 0) {
    return buildDemoSemifinalsPayload();
  }

  const duels: KnockoutDuelShowcase[] = realSemis.map((m, idx) => {
    let winnerSide: "a" | "b" | null = null;
    if (m.winnerTeamId !== null && m.winnerTeamId === m.node.teamAId) {
      winnerSide = "a";
    } else if (m.winnerTeamId !== null && m.winnerTeamId === m.node.teamBId) {
      winnerSide = "b";
    }

    return {
      matchId: m.node.tempId,
      label: `Demi-finale ${idx + 1}`,
      targetScore: m.node.targetScore,
      tableNumber: m.node.tableNumber,
      scoreTeamA: m.scoreTeamA,
      scoreTeamB: m.scoreTeamB,
      winnerSide,
      teamA: buildTeamJourneyFromSnapshot({
        snapshot,
        teamId: m.node.teamAId,
        fallbackName: m.teamAName,
        fallbackPlayers: m.teamAPlayers,
        fallbackNickname: m.teamANickname,
        seed: m.node.seedA,
        roundsLabel: "Vainqueur Quart",
      }),
      teamB: buildTeamJourneyFromSnapshot({
        snapshot,
        teamId: m.node.teamBId,
        fallbackName: m.teamBName,
        fallbackPlayers: m.teamBPlayers,
        fallbackNickname: m.teamBNickname,
        seed: m.node.seedB,
        roundsLabel: "Vainqueur Quart",
      }),
    };
  });

  return {
    duels,
    isDemoData: false,
  };
}

function computeEveningStats(
  snapshot: LiveTournamentSnapshot,
  finalMatch: LiveBracketMatchView | undefined,
): EveningSummaryStats {
  let matchesPlayed = 0;
  let totalPointsScored = 0;
  const pointsByTeam = new Map<string, { name: string; points: number }>();

  for (const pool of snapshot.poolStandings) {
    for (const row of pool.standings) {
      matchesPlayed += row.matchesWon;
      totalPointsScored += row.pointsScored;
      const info = snapshot.teamDisplayById?.[row.teamId];
      const displayName = info?.players ?? row.teamName;
      pointsByTeam.set(row.teamId, {
        name: displayName,
        points: row.pointsScored,
      });
    }
  }

  for (const bm of snapshot.bracketMatches) {
    if (bm.status === "completed" || bm.status === "forfeit") {
      matchesPlayed += 1;
    }
    totalPointsScored += bm.scoreTeamA + bm.scoreTeamB;
    if (bm.node.teamAId !== null) {
      const prev = pointsByTeam.get(bm.node.teamAId);
      const nextPts = (prev?.points ?? 0) + bm.scoreTeamA;
      pointsByTeam.set(bm.node.teamAId, {
        name: prev?.name ?? bm.teamAPlayers ?? bm.teamAName,
        points: nextPts,
      });
    }
    if (bm.node.teamBId !== null) {
      const prev = pointsByTeam.get(bm.node.teamBId);
      const nextPts = (prev?.points ?? 0) + bm.scoreTeamB;
      pointsByTeam.set(bm.node.teamBId, {
        name: prev?.name ?? bm.teamBPlayers ?? bm.teamBName,
        points: nextPts,
      });
    }
  }

  let bestAttackName = "Léo / Martin";
  let bestAttackPoints = 0;
  pointsByTeam.forEach((entry) => {
    if (entry.points > bestAttackPoints) {
      bestAttackPoints = entry.points;
      bestAttackName = entry.name;
    }
  });

  let finalScoreText = "1040 – 860";
  if (finalMatch !== undefined && (finalMatch.scoreTeamA > 0 || finalMatch.scoreTeamB > 0)) {
    finalScoreText = `${finalMatch.scoreTeamA} – ${finalMatch.scoreTeamB}`;
  }

  return {
    totalTeams: Math.max(2, snapshot.totalActiveTeams ?? 20),
    matchesPlayed: Math.max(1, matchesPlayed),
    totalPointsScored: Math.max(1000, totalPointsScored),
    bestAttackName,
    bestAttackPoints: Math.max(500, bestAttackPoints),
    finalScoreText,
  };
}

export function buildDemoFinalPayload(
  mode: DemoFinalVariant = "champion",
  winnerPhotoUrl?: string,
  winnerPhotoCaption?: string,
): FinalMomentPayload {
  let scoreA = 0;
  let scoreB = 0;
  let winnerSide: "a" | "b" | null = null;
  if (mode === "champion") {
    scoreA = 1040;
    scoreB = 860;
    winnerSide = "a";
  }

  return {
    duel: {
      matchId: "demo-final-1",
      label: "Grande Finale",
      targetScore: 1000,
      tableNumber: 1,
      scoreTeamA: scoreA,
      scoreTeamB: scoreB,
      winnerSide,
      teamA: {
        teamId: "demo-seed-1",
        players: "Léo / Martin",
        nickname: "Atout Maître",
        seed: 1,
        poolLabel: "Poule A",
        poolRankLabel: "1er de poule",
        pointsScored: 3980,
        roundsPassedLabel: "Invaincus · 8e · Quart · Demie",
      },
      teamB: {
        teamId: "demo-4e-d",
        players: "Gaston / Mathis",
        nickname: "Capot ou Rien",
        seed: 16,
        poolLabel: "Poule D",
        poolRankLabel: "Repêché (4e)",
        pointsScored: 3610,
        roundsPassedLabel: "Repêché · 8e · Quart · Demie",
      },
    },
    mode,
    winnerPhotoUrl: winnerPhotoUrl ?? "/assets/vainqueurs/vainqueur-01.jpg",
    winnerPhotoCaption: winnerPhotoCaption ?? "Champions Coinch'Eirb · ENSEIRB-MATMECA",
    stats: {
      totalTeams: 20,
      matchesPlayed: 45,
      totalPointsScored: 34820,
      bestAttackName: "Léo / Martin",
      bestAttackPoints: 3980,
      finalScoreText: "1040 – 860",
    },
    isDemoData: true,
  };
}

export function resolveFinalPayload(
  snapshot: LiveTournamentSnapshot,
  forcedMode?: DemoFinalVariant,
): FinalMomentPayload {
  const finalMatch = snapshot.bracketMatches.find(
    (m) =>
      m.node.phase === "final" &&
      m.node.teamAId !== null &&
      m.node.teamBId !== null,
  );

  if (finalMatch === undefined) {
    return buildDemoFinalPayload(
      forcedMode ?? "champion",
      snapshot.winnerPhotoUrl,
      snapshot.winnerPhotoCaption,
    );
  }

  let winnerSide: "a" | "b" | null = null;
  if (
    finalMatch.winnerTeamId !== null &&
    finalMatch.winnerTeamId === finalMatch.node.teamAId
  ) {
    winnerSide = "a";
  } else if (
    finalMatch.winnerTeamId !== null &&
    finalMatch.winnerTeamId === finalMatch.node.teamBId
  ) {
    winnerSide = "b";
  }

  let mode: DemoFinalVariant = "intro";
  if (forcedMode !== undefined) {
    mode = forcedMode;
  } else if (
    winnerSide !== null &&
    (finalMatch.status === "completed" || finalMatch.status === "forfeit")
  ) {
    mode = "champion";
  }

  return {
    duel: {
      matchId: finalMatch.node.tempId,
      label: "Grande Finale",
      targetScore: finalMatch.node.targetScore,
      tableNumber: finalMatch.node.tableNumber,
      scoreTeamA: finalMatch.scoreTeamA,
      scoreTeamB: finalMatch.scoreTeamB,
      winnerSide,
      teamA: buildTeamJourneyFromSnapshot({
        snapshot,
        teamId: finalMatch.node.teamAId,
        fallbackName: finalMatch.teamAName,
        fallbackPlayers: finalMatch.teamAPlayers,
        fallbackNickname: finalMatch.teamANickname,
        seed: finalMatch.node.seedA,
        roundsLabel: "Finaliste · Haut de tableau",
      }),
      teamB: buildTeamJourneyFromSnapshot({
        snapshot,
        teamId: finalMatch.node.teamBId,
        fallbackName: finalMatch.teamBName,
        fallbackPlayers: finalMatch.teamBPlayers,
        fallbackNickname: finalMatch.teamBNickname,
        seed: finalMatch.node.seedB,
        roundsLabel: "Finaliste · Bas de tableau",
      }),
    },
    mode,
    winnerPhotoUrl:
      snapshot.winnerPhotoUrl ?? "/assets/vainqueurs/vainqueur-01.jpg",
    winnerPhotoCaption:
      snapshot.winnerPhotoCaption ?? "Champions Coinch'Eirb · ENSEIRB-MATMECA",
    stats: computeEveningStats(snapshot, finalMatch),
    isDemoData: false,
  };
}
