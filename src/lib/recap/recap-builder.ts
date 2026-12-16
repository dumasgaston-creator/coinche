import type {
  AnnualRankSnapshotEntry,
  EveningRecapPayload,
  RecapAnnualEntry,
  RecapPersonalJourney,
} from "@/lib/recap/types";

// Calcule les places gagnees / perdues (rankDelta > 0 => monte ↑, < 0 => descend ↓)
export function computeAnnualRankingDeltas(
  beforeEntries: AnnualRankSnapshotEntry[],
  afterEntries: AnnualRankSnapshotEntry[],
  championNames: string[] = [],
  limit = 10,
): RecapAnnualEntry[] {
  const beforeMap = new Map<string, AnnualRankSnapshotEntry>();
  for (const b of beforeEntries) {
    beforeMap.set(b.playerId, b);
  }

  const championNormalized = championNames.map((n) => n.trim().toLowerCase());
  const sortedAfter = [...afterEntries]
    .sort((a, b) => {
      if (a.rank !== b.rank) {
        return a.rank - b.rank;
      }
      return b.points - a.points;
    })
    .slice(0, limit);

  return sortedAfter.map((after, index) => {
    const rankAfter = index + 1;
    const prev = beforeMap.get(after.playerId);
    let rankBefore = rankAfter;
    let pointsBefore = after.points;
    if (prev !== undefined) {
      rankBefore = prev.rank;
      pointsBefore = prev.points;
    } else {
      // Nouvel entrant dans le Top 10 : considere 11e avant la soiree
      rankBefore = Math.max(rankAfter, limit + 1);
      pointsBefore = Math.max(0, after.points - 180);
    }

    const lowerName = after.displayName.trim().toLowerCase();
    let isChampionTonight = false;
    for (const champ of championNormalized) {
      if (champ.length > 0 && lowerName.includes(champ)) {
        isChampionTonight = true;
      }
    }

    return {
      playerId: after.playerId,
      displayName: after.displayName,
      rankBefore,
      rankAfter,
      rankDelta: rankBefore - rankAfter,
      pointsBefore,
      pointsAfter: after.points,
      pointsGained: Math.max(0, after.points - pointsBefore),
      isChampionTonight,
    };
  });
}

// Jeu de donnees realiste complet pour M6 (fonctionne immediatement en demo & avant premiere cloture)
export function buildDemoEveningRecapPayload(params?: {
  tournamentId?: string;
  teamCode?: string | null;
}): EveningRecapPayload {
  const beforeTop: AnnualRankSnapshotEntry[] = [
    { playerId: "p-manon", displayName: "Manon B.", rank: 1, points: 1420 },
    { playerId: "p-paul", displayName: "Paul R.", rank: 2, points: 1380 },
    { playerId: "p-leo", displayName: "Léo D.", rank: 3, points: 1310 },
    { playerId: "p-camille", displayName: "Camille L.", rank: 4, points: 1270 },
    { playerId: "p-martin", displayName: "Martin V.", rank: 5, points: 1240 },
    { playerId: "p-sarah", displayName: "Sarah K.", rank: 6, points: 1180 },
    { playerId: "p-gaston", displayName: "Gaston M.", rank: 7, points: 1120 },
    { playerId: "p-hugo", displayName: "Hugo T.", rank: 8, points: 1090 },
    { playerId: "p-mathis", displayName: "Mathis P.", rank: 9, points: 1040 },
    { playerId: "p-ines", displayName: "Inès C.", rank: 10, points: 980 },
  ];

  const afterTop: AnnualRankSnapshotEntry[] = [
    { playerId: "p-leo", displayName: "Léo D.", rank: 1, points: 1610 },
    { playerId: "p-martin", displayName: "Martin V.", rank: 2, points: 1540 },
    { playerId: "p-manon", displayName: "Manon B.", rank: 3, points: 1510 },
    { playerId: "p-paul", displayName: "Paul R.", rank: 4, points: 1470 },
    { playerId: "p-gaston", displayName: "Gaston M.", rank: 5, points: 1360 },
    { playerId: "p-camille", displayName: "Camille L.", rank: 6, points: 1350 },
    { playerId: "p-mathis", displayName: "Mathis P.", rank: 7, points: 1280 },
    { playerId: "p-sarah", displayName: "Sarah K.", rank: 8, points: 1240 },
    { playerId: "p-ines", displayName: "Inès C.", rank: 9, points: 1110 },
    { playerId: "p-hugo", displayName: "Hugo T.", rank: 10, points: 1100 },
  ];

  const annualTop10 = computeAnnualRankingDeltas(
    beforeTop,
    afterTop,
    ["Léo", "Martin"],
    10,
  );

  let personalJourney: RecapPersonalJourney | null = null;
  const rawCode = params?.teamCode?.trim() ?? "";
  if (rawCode.length > 0) {
    const upper = rawCode.toUpperCase();
    if (upper === "ATOUT" || upper === "CHAMP" || upper === "LEO") {
      personalJourney = {
        teamCode: upper,
        teamName: "Atout Maître",
        playersLabel: "Léo / Martin",
        eveningRankLabel: "1er · Champions",
        eveningPoints: 3980,
        matchesWon: 7,
        matchesPlayed: 7,
        annualRankAfter: 1,
        annualRankDelta: 2,
      };
    } else {
      personalJourney = {
        teamCode: upper,
        teamName: "Capot ou Rien",
        playersLabel: "Gaston / Mathis",
        eveningRankLabel: "2e · Finalistes",
        eveningPoints: 3610,
        matchesWon: 4,
        matchesPlayed: 7,
        annualRankAfter: 5,
        annualRankDelta: 2,
      };
    }
  }

  return {
    tournamentId:
      params?.tournamentId ?? "00000000-0000-4000-8000-000000000001",
    tournamentTitle: "Tournoi Coinch'Eirb · BAR ENSEIRB-MATMECA",
    schoolYear: "2026-2027",
    dateLabel: "Soirée officielle · ENSEIRB-MATMECA",
    computedAt: new Date().toISOString(),
    isDemoData: true,
    champion: {
      teamId: "demo-seed-1",
      teamName: "Atout Maître",
      player1Name: "Léo",
      player2Name: "Martin",
      playersLabel: "Léo / Martin",
      winnerPhotoUrl: "/assets/vainqueurs/vainqueur-01.jpg",
      winnerPhotoCaption: "Champions Coinch'Eirb · BAR ENSEIRB-MATMECA",
    },
    finalDuel: {
      teamAName: "Atout Maître",
      teamAPlayers: "Léo / Martin",
      scoreA: 1040,
      teamBName: "Capot ou Rien",
      teamBPlayers: "Gaston / Mathis",
      scoreB: 860,
      winnerSide: "a",
      targetScore: 1000,
    },
    championPath: [
      {
        id: "path-pool",
        phaseLabel: "Poules (1er · Poule A)",
        targetLabel: "3V – 0D",
        opponentPlayers: "Poule A invaincue",
        scoreFor: 1120,
        scoreAgainst: 610,
      },
      {
        id: "path-r16",
        phaseLabel: "Huitième de finale",
        targetLabel: "500 pts",
        opponentPlayers: "Emma / Arthur",
        scoreFor: 540,
        scoreAgainst: 310,
      },
      {
        id: "path-qf",
        phaseLabel: "Quart de finale",
        targetLabel: "600 pts",
        opponentPlayers: "Angèle / Kamila",
        scoreFor: 620,
        scoreAgainst: 440,
      },
      {
        id: "path-sf",
        phaseLabel: "Demi-finale",
        targetLabel: "700 pts",
        opponentPlayers: "Camille / Hugo",
        scoreFor: 730,
        scoreAgainst: 580,
      },
      {
        id: "path-final",
        phaseLabel: "Grande Finale",
        targetLabel: "1000 pts",
        opponentPlayers: "Gaston / Mathis",
        scoreFor: 1040,
        scoreAgainst: 860,
      },
    ],
    compactBracket: [
      {
        phase: "quarterfinals",
        label: "Quarts",
        targetLabel: "600",
        matches: [
          {
            id: "cb-q1",
            teamA: "Léo / Martin",
            teamB: "Angèle / Kamila",
            scoreA: 620,
            scoreB: 440,
            winnerSide: "a",
          },
          {
            id: "cb-q2",
            teamA: "Camille / Hugo",
            teamB: "Inès / Théo",
            scoreA: 610,
            scoreB: 490,
            winnerSide: "a",
          },
          {
            id: "cb-q3",
            teamA: "Manon / Paul",
            teamB: "Chloé / Tom",
            scoreA: 640,
            scoreB: 510,
            winnerSide: "a",
          },
          {
            id: "cb-q4",
            teamA: "Sarah / Quentin",
            teamB: "Gaston / Mathis",
            scoreA: 530,
            scoreB: 630,
            winnerSide: "b",
          },
        ],
      },
      {
        phase: "semifinals",
        label: "Demies",
        targetLabel: "700",
        matches: [
          {
            id: "cb-s1",
            teamA: "Léo / Martin",
            teamB: "Camille / Hugo",
            scoreA: 730,
            scoreB: 580,
            winnerSide: "a",
          },
          {
            id: "cb-s2",
            teamA: "Manon / Paul",
            teamB: "Gaston / Mathis",
            scoreA: 660,
            scoreB: 720,
            winnerSide: "b",
          },
        ],
      },
      {
        phase: "final",
        label: "Finale",
        targetLabel: "1000",
        matches: [
          {
            id: "cb-f1",
            teamA: "Léo / Martin",
            teamB: "Gaston / Mathis",
            scoreA: 1040,
            scoreB: 860,
            winnerSide: "a",
          },
        ],
      },
    ],
    annualTop10,
    personalJourney,
  };
}
