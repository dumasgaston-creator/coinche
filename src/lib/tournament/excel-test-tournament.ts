import { normalizeComparisonKey } from "@/lib/security/sanitize";
import type { GeneratedPool } from "@/lib/tournament/types";
import type {
  UnifiedDealRecord,
  UnifiedMatchRecord,
  UnifiedTeamRecord,
  UnifiedTournamentMeta,
  UnifiedTournamentState,
} from "@/lib/tournament/live-store-types";

interface RawExcelTeamSpec {
  id: string;
  key: string;
  p1: string;
  p2: string;
  poolNumber: number;
  shortCode: string;
}

const EXCEL_TEAMS: readonly RawExcelTeamSpec[] = [
  // Poule A
  { id: "team-a1", key: "kamila/angele", p1: "Kamila", p2: "Angèle", poolNumber: 1, shortCode: "A1KA" },
  { id: "team-a2", key: "gaston/jules", p1: "Gaston", p2: "Jules", poolNumber: 1, shortCode: "A2GJ" },
  { id: "team-a3", key: "gabriel/clovis", p1: "Gabriel", p2: "Clovis", poolNumber: 1, shortCode: "A3GC" },
  { id: "team-a4", key: "joe/titou", p1: "Joe", p2: "Titou", poolNumber: 1, shortCode: "A4JT" },
  // Poule B
  { id: "team-b1", key: "chahe/antonin", p1: "Chahe", p2: "Antonin", poolNumber: 2, shortCode: "B1CA" },
  { id: "team-b2", key: "puff/baptiste", p1: "Puff", p2: "Baptiste", poolNumber: 2, shortCode: "B2PB" },
  { id: "team-b3", key: "martin/ulysse", p1: "Martin", p2: "Ulysse", poolNumber: 2, shortCode: "B3MU" },
  { id: "team-b4", key: "marie/kiekie", p1: "Marie", p2: "Kiekie", poolNumber: 2, shortCode: "B4MK" },
  // Poule C
  { id: "team-c1", key: "maxence/thomas", p1: "Maxence", p2: "Thomas", poolNumber: 3, shortCode: "C1MT" },
  { id: "team-c2", key: "anya/pierre", p1: "Anya", p2: "Pierre", poolNumber: 3, shortCode: "C2AP" },
  { id: "team-c3", key: "elie/nael", p1: "Elie", p2: "Naël", poolNumber: 3, shortCode: "C3EN" },
  { id: "team-c4", key: "benoit/sacha", p1: "Benoit", p2: "Sacha", poolNumber: 3, shortCode: "C4BS" },
  // Poule D
  { id: "team-d1", key: "litchi/tom", p1: "Litchi", p2: "Tom", poolNumber: 4, shortCode: "D1LT" },
  { id: "team-d2", key: "rodri/neto", p1: "Rodri", p2: "Neto", poolNumber: 4, shortCode: "D2RN" },
  { id: "team-d3", key: "marion/lilian", p1: "Marion", p2: "Lilian", poolNumber: 4, shortCode: "D3ML" },
  { id: "team-d4", key: "lelio/arnaud", p1: "Lelio", p2: "Arnaud", poolNumber: 4, shortCode: "D4LA" },
  // Poule E
  { id: "team-e1", key: "lenny/dona", p1: "Lenny", p2: "Dona", poolNumber: 5, shortCode: "E1LD" },
  { id: "team-e2", key: "philo/maxime", p1: "Philo", p2: "Maxime", poolNumber: 5, shortCode: "E2PM" },
  { id: "team-e3", key: "belly/thib", p1: "Belly", p2: "Thib", poolNumber: 5, shortCode: "E3BT" },
  { id: "team-e4", key: "maxence/ghezzouz", p1: "Maxence", p2: "Ghezzouz", poolNumber: 5, shortCode: "E4MG" },
  // Poule F
  { id: "team-f1", key: "mathis/timeo", p1: "Mathis", p2: "Timeo", poolNumber: 6, shortCode: "F1MT" },
  { id: "team-f2", key: "nolan/remi", p1: "Nolan", p2: "Rémi", poolNumber: 6, shortCode: "F2NR" },
  { id: "team-f3", key: "mathis/showshow", p1: "Mathis", p2: "Showshow", poolNumber: 6, shortCode: "F3MS" },
];

interface RawPoolMatchSpec {
  poolNumber: number;
  poolLabel: string;
  matchIndex: number;
  teamAKey: string;
  scoreA: number;
  teamBKey: string;
  scoreB: number;
}

const EXCEL_POOL_MATCHES: readonly RawPoolMatchSpec[] = [
  // Poule A
  { poolNumber: 1, poolLabel: "Poule A", matchIndex: 1, teamAKey: "kamila/angele", scoreA: 610, teamBKey: "gaston/jules", scoreB: 390 },
  { poolNumber: 1, poolLabel: "Poule A", matchIndex: 2, teamAKey: "gabriel/clovis", scoreA: 590, teamBKey: "joe/titou", scoreB: 530 },
  { poolNumber: 1, poolLabel: "Poule A", matchIndex: 3, teamAKey: "kamila/angele", scoreA: 240, teamBKey: "gabriel/clovis", scoreB: 330 },
  { poolNumber: 1, poolLabel: "Poule A", matchIndex: 4, teamAKey: "gaston/jules", scoreA: 540, teamBKey: "joe/titou", scoreB: 380 },
  { poolNumber: 1, poolLabel: "Poule A", matchIndex: 5, teamAKey: "kamila/angele", scoreA: 320, teamBKey: "joe/titou", scoreB: 410 },
  { poolNumber: 1, poolLabel: "Poule A", matchIndex: 6, teamAKey: "gaston/jules", scoreA: 410, teamBKey: "gabriel/clovis", scoreB: 380 },
  // Poule B
  { poolNumber: 2, poolLabel: "Poule B", matchIndex: 1, teamAKey: "chahe/antonin", scoreA: 210, teamBKey: "puff/baptiste", scoreB: 370 },
  { poolNumber: 2, poolLabel: "Poule B", matchIndex: 2, teamAKey: "martin/ulysse", scoreA: 440, teamBKey: "marie/kiekie", scoreB: 320 },
  { poolNumber: 2, poolLabel: "Poule B", matchIndex: 3, teamAKey: "chahe/antonin", scoreA: 510, teamBKey: "martin/ulysse", scoreB: 160 },
  { poolNumber: 2, poolLabel: "Poule B", matchIndex: 4, teamAKey: "puff/baptiste", scoreA: 260, teamBKey: "marie/kiekie", scoreB: 420 },
  { poolNumber: 2, poolLabel: "Poule B", matchIndex: 5, teamAKey: "chahe/antonin", scoreA: 410, teamBKey: "marie/kiekie", scoreB: 320 },
  { poolNumber: 2, poolLabel: "Poule B", matchIndex: 6, teamAKey: "puff/baptiste", scoreA: 180, teamBKey: "martin/ulysse", scoreB: 310 },
  // Poule C
  { poolNumber: 3, poolLabel: "Poule C", matchIndex: 1, teamAKey: "maxence/thomas", scoreA: 260, teamBKey: "anya/pierre", scoreB: 360 },
  { poolNumber: 3, poolLabel: "Poule C", matchIndex: 2, teamAKey: "elie/nael", scoreA: 400, teamBKey: "benoit/sacha", scoreB: 220 },
  { poolNumber: 3, poolLabel: "Poule C", matchIndex: 3, teamAKey: "maxence/thomas", scoreA: 160, teamBKey: "elie/nael", scoreB: 680 },
  { poolNumber: 3, poolLabel: "Poule C", matchIndex: 4, teamAKey: "anya/pierre", scoreA: 540, teamBKey: "benoit/sacha", scoreB: 130 },
  { poolNumber: 3, poolLabel: "Poule C", matchIndex: 5, teamAKey: "maxence/thomas", scoreA: 470, teamBKey: "benoit/sacha", scoreB: 420 },
  { poolNumber: 3, poolLabel: "Poule C", matchIndex: 6, teamAKey: "anya/pierre", scoreA: 670, teamBKey: "elie/nael", scoreB: 200 },
  // Poule D
  { poolNumber: 4, poolLabel: "Poule D", matchIndex: 1, teamAKey: "litchi/tom", scoreA: 250, teamBKey: "rodri/neto", scoreB: 340 },
  { poolNumber: 4, poolLabel: "Poule D", matchIndex: 2, teamAKey: "marion/lilian", scoreA: 510, teamBKey: "lelio/arnaud", scoreB: 130 },
  { poolNumber: 4, poolLabel: "Poule D", matchIndex: 3, teamAKey: "litchi/tom", scoreA: 460, teamBKey: "marion/lilian", scoreB: 230 },
  { poolNumber: 4, poolLabel: "Poule D", matchIndex: 4, teamAKey: "rodri/neto", scoreA: 330, teamBKey: "lelio/arnaud", scoreB: 270 },
  { poolNumber: 4, poolLabel: "Poule D", matchIndex: 5, teamAKey: "litchi/tom", scoreA: 690, teamBKey: "lelio/arnaud", scoreB: 20 },
  { poolNumber: 4, poolLabel: "Poule D", matchIndex: 6, teamAKey: "rodri/neto", scoreA: 490, teamBKey: "marion/lilian", scoreB: 90 },
  // Poule E
  { poolNumber: 5, poolLabel: "Poule E", matchIndex: 1, teamAKey: "lenny/dona", scoreA: 380, teamBKey: "philo/maxime", scoreB: 280 },
  { poolNumber: 5, poolLabel: "Poule E", matchIndex: 2, teamAKey: "belly/thib", scoreA: 120, teamBKey: "maxence/ghezzouz", scoreB: 530 },
  { poolNumber: 5, poolLabel: "Poule E", matchIndex: 3, teamAKey: "lenny/dona", scoreA: 670, teamBKey: "belly/thib", scoreB: 0 },
  { poolNumber: 5, poolLabel: "Poule E", matchIndex: 4, teamAKey: "philo/maxime", scoreA: 100, teamBKey: "maxence/ghezzouz", scoreB: 440 },
  { poolNumber: 5, poolLabel: "Poule E", matchIndex: 5, teamAKey: "lenny/dona", scoreA: 0, teamBKey: "maxence/ghezzouz", scoreB: 880 },
  { poolNumber: 5, poolLabel: "Poule E", matchIndex: 6, teamAKey: "philo/maxime", scoreA: 200, teamBKey: "belly/thib", scoreB: 400 },
  // Poule F
  { poolNumber: 6, poolLabel: "Poule F", matchIndex: 1, teamAKey: "mathis/timeo", scoreA: 220, teamBKey: "nolan/remi", scoreB: 550 },
  { poolNumber: 6, poolLabel: "Poule F", matchIndex: 2, teamAKey: "mathis/timeo", scoreA: 340, teamBKey: "mathis/showshow", scoreB: 540 },
  { poolNumber: 6, poolLabel: "Poule F", matchIndex: 3, teamAKey: "nolan/remi", scoreA: 280, teamBKey: "mathis/showshow", scoreB: 380 },
];

const SEED_BY_KEY: Record<string, number> = {
  "maxence/ghezzouz": 1,
  "anya/pierre": 2,
  "rodri/neto": 3,
  "mathis/showshow": 4,
  "chahe/antonin": 5,
  "gabriel/clovis": 6,
  "litchi/tom": 7,
  "elie/nael": 8,
  "gaston/jules": 9,
  "martin/ulysse": 10,
  "lenny/dona": 11,
  "nolan/remi": 12,
  "kamila/angele": 13,
  "marie/kiekie": 14,
  "marion/lilian": 15,
  "maxence/thomas": 16,
};

function makeSyntheticDeals(
  matchId: string,
  scoreA: number,
  scoreB: number,
): UnifiedDealRecord[] {
  return [
    {
      id: `${matchId}-d1`,
      dealNumber: 1,
      pointsTeamA: scoreA,
      pointsTeamB: scoreB,
      isTiebreaker: false,
      specialAnnouncement: null,
      announcementOutcome: null,
      parlantePenalty: false,
    },
  ];
}

/**
 * Construit l'etat complet du tournoi reel importe depuis `Tournoi_Coincheirb_avec_huitiemes.xlsx`
 * (23 equipes, 6 poules A-F, 33 matchs de poules + Huitiemes H1-H8, Quarts Q1-Q4, Demies D1-D2 et Finale).
 */
export function createExcelTestTournamentWithHuitiemesState(): UnifiedTournamentState {
  const teamIdByKey = new Map<string, string>();
  const teams: UnifiedTeamRecord[] = EXCEL_TEAMS.map((spec, idx) => {
    teamIdByKey.set(spec.key, spec.id);
    const fullName = `${spec.p1} / ${spec.p2}`;
    return {
      id: spec.id,
      teamName: fullName,
      normalizedName: normalizeComparisonKey(fullName),
      player1Name: spec.p1,
      player2Name: spec.p2,
      checkedIn: true,
      isForfeit: false,
      seedOrder: idx + 1,
      shortCode: spec.shortCode,
      promotionLabel: "ENSEIRB-MATMECA",
      player1LinkedAccount: null,
      player2LinkedAccount: null,
    };
  });

  const poolLabels = ["Poule A", "Poule B", "Poule C", "Poule D", "Poule E", "Poule F"];
  const pools: GeneratedPool[] = poolLabels.map((label, idx) => {
    const poolNumber = idx + 1;
    const poolTeams = EXCEL_TEAMS.filter(
      (t) => t.poolNumber === poolNumber,
    ).map((t, pos) => ({
      teamId: t.id,
      teamName: `${t.p1} / ${t.p2}`,
      positionInPool: pos + 1,
    }));

    return {
      poolNumber,
      poolLabel: label,
      size: poolTeams.length,
      assignedTableStart: (poolNumber - 1) * 2 + 1,
      assignedTableCount: 2,
      teams: poolTeams,
    };
  });

  const matches: UnifiedMatchRecord[] = [];

  for (const pm of EXCEL_POOL_MATCHES) {
    const teamAId = teamIdByKey.get(pm.teamAKey) ?? null;
    const teamBId = teamIdByKey.get(pm.teamBKey) ?? null;
    let winnerId = teamAId;
    if (pm.scoreB > pm.scoreA) {
      winnerId = teamBId;
    }
    const roundNumber = Math.ceil(pm.matchIndex / 2);
    const tableNumber =
      (pm.poolNumber - 1) * 2 + ((pm.matchIndex - 1) % 2) + 1;
    const matchId = `pool-${pm.poolNumber}-m-${pm.matchIndex}`;

    matches.push({
      id: matchId,
      phase: "pool",
      poolNumber: pm.poolNumber,
      poolLabel: pm.poolLabel,
      roundNumber,
      bracketSlot: null,
      tableNumber,
      teamAId,
      teamBId,
      seedA: null,
      seedB: null,
      scoreTeamA: pm.scoreA,
      scoreTeamB: pm.scoreB,
      targetScore: null,
      maxDeals: 5,
      dealsPlayed: 5,
      deals: makeSyntheticDeals(matchId, pm.scoreA, pm.scoreB),
      isDirectFinalScore: true,
      status: "completed",
      winnerTeamId: winnerId,
      forfeitTeamId: null,
      lockedByAdmin: false,
      nextMatchId: null,
      nextMatchSlot: null,
      highlightNote: null,
      updatedByRole: "admin",
      updatedAtLabel: "20h15",
    });
  }

  // Huitiemes de finale (H1..H8)
  const r16Specs: ReadonlyArray<{
    slot: number;
    keyA: string;
    scoreA: number;
    keyB: string;
    scoreB: number;
    nextId: string;
    nextSlot: "team_a" | "team_b";
  }> = [
    { slot: 1, keyA: "maxence/ghezzouz", scoreA: 710, keyB: "maxence/thomas", scoreB: 0, nextId: "ko-qf-1", nextSlot: "team_a" },
    { slot: 2, keyA: "chahe/antonin", scoreA: 590, keyB: "nolan/remi", scoreB: 250, nextId: "ko-qf-1", nextSlot: "team_b" },
    { slot: 3, keyA: "anya/pierre", scoreA: 0, keyB: "marion/lilian", scoreB: 1, nextId: "ko-qf-2", nextSlot: "team_a" },
    { slot: 4, keyA: "gabriel/clovis", scoreA: 490, keyB: "lenny/dona", scoreB: 590, nextId: "ko-qf-2", nextSlot: "team_b" },
    { slot: 5, keyA: "rodri/neto", scoreA: 550, keyB: "marie/kiekie", scoreB: 470, nextId: "ko-qf-3", nextSlot: "team_a" },
    { slot: 6, keyA: "litchi/tom", scoreA: 120, keyB: "martin/ulysse", scoreB: 650, nextId: "ko-qf-3", nextSlot: "team_b" },
    { slot: 7, keyA: "mathis/showshow", scoreA: 640, keyB: "kamila/angele", scoreB: 160, nextId: "ko-qf-4", nextSlot: "team_a" },
    { slot: 8, keyA: "elie/nael", scoreA: 560, keyB: "gaston/jules", scoreB: 0, nextId: "ko-qf-4", nextSlot: "team_b" },
  ];

  for (const h of r16Specs) {
    const id = `ko-r16-${h.slot}`;
    const tA = teamIdByKey.get(h.keyA) ?? null;
    const tB = teamIdByKey.get(h.keyB) ?? null;
    let win = tA;
    if (h.scoreB > h.scoreA) {
      win = tB;
    }
    matches.push({
      id,
      phase: "round_of_16",
      poolNumber: null,
      poolLabel: null,
      roundNumber: 1,
      bracketSlot: h.slot,
      tableNumber: h.slot,
      teamAId: tA,
      teamBId: tB,
      seedA: SEED_BY_KEY[h.keyA] ?? h.slot,
      seedB: SEED_BY_KEY[h.keyB] ?? 17 - h.slot,
      scoreTeamA: h.scoreA,
      scoreTeamB: h.scoreB,
      targetScore: 500,
      maxDeals: null,
      dealsPlayed: 4,
      deals: makeSyntheticDeals(id, h.scoreA, h.scoreB),
      isDirectFinalScore: true,
      status: "completed",
      winnerTeamId: win,
      forfeitTeamId: null,
      lockedByAdmin: false,
      nextMatchId: h.nextId,
      nextMatchSlot: h.nextSlot,
      highlightNote: `H${h.slot}`,
      updatedByRole: "admin",
      updatedAtLabel: "21h10",
    });
  }

  // Quarts de finale (Q1..Q4)
  const qfSpecs: ReadonlyArray<{
    slot: number;
    keyA: string;
    scoreA: number;
    keyB: string;
    scoreB: number;
    nextId: string;
    nextSlot: "team_a" | "team_b";
  }> = [
    { slot: 1, keyA: "maxence/ghezzouz", scoreA: 830, keyB: "chahe/antonin", scoreB: 660, nextId: "ko-sf-1", nextSlot: "team_a" },
    { slot: 2, keyA: "marion/lilian", scoreA: 850, keyB: "lenny/dona", scoreB: 530, nextId: "ko-sf-1", nextSlot: "team_b" },
    { slot: 3, keyA: "rodri/neto", scoreA: 830, keyB: "martin/ulysse", scoreB: 660, nextId: "ko-sf-2", nextSlot: "team_a" },
    { slot: 4, keyA: "mathis/showshow", scoreA: 800, keyB: "elie/nael", scoreB: 610, nextId: "ko-sf-2", nextSlot: "team_b" },
  ];

  for (const q of qfSpecs) {
    const id = `ko-qf-${q.slot}`;
    const tA = teamIdByKey.get(q.keyA) ?? null;
    const tB = teamIdByKey.get(q.keyB) ?? null;
    let win = tA;
    if (q.scoreB > q.scoreA) {
      win = tB;
    }
    matches.push({
      id,
      phase: "quarterfinals",
      poolNumber: null,
      poolLabel: null,
      roundNumber: 2,
      bracketSlot: q.slot,
      tableNumber: q.slot,
      teamAId: tA,
      teamBId: tB,
      seedA: SEED_BY_KEY[q.keyA] ?? null,
      seedB: SEED_BY_KEY[q.keyB] ?? null,
      scoreTeamA: q.scoreA,
      scoreTeamB: q.scoreB,
      targetScore: 600,
      maxDeals: null,
      dealsPlayed: 5,
      deals: makeSyntheticDeals(id, q.scoreA, q.scoreB),
      isDirectFinalScore: true,
      status: "completed",
      winnerTeamId: win,
      forfeitTeamId: null,
      lockedByAdmin: false,
      nextMatchId: q.nextId,
      nextMatchSlot: q.nextSlot,
      highlightNote: `Q${q.slot}`,
      updatedByRole: "admin",
      updatedAtLabel: "21h55",
    });
  }

  // Demi-finales (D1 terminee, D2 en cours/800)
  const sf1A = teamIdByKey.get("maxence/ghezzouz") ?? null;
  const sf1B = teamIdByKey.get("marion/lilian") ?? null;
  matches.push({
    id: "ko-sf-1",
    phase: "semifinals",
    poolNumber: null,
    poolLabel: null,
    roundNumber: 3,
    bracketSlot: 1,
    tableNumber: 1,
    teamAId: sf1A,
    teamBId: sf1B,
    seedA: 1,
    seedB: 15,
    scoreTeamA: 870,
    scoreTeamB: 460,
    targetScore: 700,
    maxDeals: null,
    dealsPlayed: 5,
    deals: makeSyntheticDeals("ko-sf-1", 870, 460),
    isDirectFinalScore: true,
    status: "completed",
    winnerTeamId: sf1A,
    forfeitTeamId: null,
    lockedByAdmin: false,
    nextMatchId: "ko-final-1",
    nextMatchSlot: "team_a",
    highlightNote: "D1",
    updatedByRole: "admin",
    updatedAtLabel: "22h35",
  });

  const sf2A = teamIdByKey.get("rodri/neto") ?? null;
  const sf2B = teamIdByKey.get("mathis/showshow") ?? null;
  matches.push({
    id: "ko-sf-2",
    phase: "semifinals",
    poolNumber: null,
    poolLabel: null,
    roundNumber: 3,
    bracketSlot: 2,
    tableNumber: 2,
    teamAId: sf2A,
    teamBId: sf2B,
    seedA: 3,
    seedB: 4,
    scoreTeamA: 640,
    scoreTeamB: 800,
    targetScore: 700,
    maxDeals: null,
    dealsPlayed: 5,
    deals: makeSyntheticDeals("ko-sf-2", 640, 800),
    isDirectFinalScore: true,
    status: "completed",
    winnerTeamId: sf2B,
    forfeitTeamId: null,
    lockedByAdmin: false,
    nextMatchId: "ko-final-1",
    nextMatchSlot: "team_b",
    highlightNote: "D2",
    updatedByRole: "admin",
    updatedAtLabel: "22h40",
  });

  // Grande Finale (Maxence / Ghezzouz vs Mathis / Showshow : 890 - 1000)
  matches.push({
    id: "ko-final-1",
    phase: "final",
    poolNumber: null,
    poolLabel: null,
    roundNumber: 4,
    bracketSlot: 1,
    tableNumber: 1,
    teamAId: sf1A,
    teamBId: sf2B,
    seedA: 1,
    seedB: 4,
    scoreTeamA: 890,
    scoreTeamB: 1000,
    targetScore: 1000,
    maxDeals: null,
    dealsPlayed: 6,
    deals: makeSyntheticDeals("ko-final-1", 890, 1000),
    isDirectFinalScore: true,
    status: "completed",
    winnerTeamId: sf2B,
    forfeitTeamId: null,
    lockedByAdmin: false,
    nextMatchId: null,
    nextMatchSlot: null,
    highlightNote: "Grande Finale 1000 pts · Vainqueurs Mathis / Showshow (1000 – 890)",
    updatedByRole: "admin",
    updatedAtLabel: "23h15",
  });

  const tournament: UnifiedTournamentMeta = {
    id: "00000000-0000-4000-8000-000000000001",
    title: "Voulez-vous coincher avec moi ce soir ?",
    eventDate: "2026-11-29",
    eventDateLabel: "Tournoi Hors Classement Annuel · 23 équipes & Huitièmes",
    startsAtLabel: "18h30",
    schoolYear: "2026-2027",
    status: "completed",
    registrationsLocked: true,
    playerScoreEditingEnabled: true,
    roundOf16Threshold: 12,
    dealsPerPoolMatch: 5,
    targetScoreR16: 500,
    targetScoreQf: 600,
    targetScoreSf: 700,
    targetScoreFinal: 1000,
    posterUrl: "/assets/affiche-soiree.jpg",
    posterMimeLabel: "image/jpeg",
    posterSizeLabel: "Affiche officielle",
    winnerPhotoUrl: "/assets/vainqueurs/vainqueur-01.jpg",
    winnerPhotoCaption: "Vainqueurs : Mathis / Showshow (1000 – 890 vs Maxence / Ghezzouz)",
    excludeFromAnnualRanking: true,
  };

  return {
    schemaVersion: 2,
    updatedAt: new Date().toISOString(),
    tournament,
    teams,
    pools,
    matches,
    alerts: [],
    liveFeed: [],
  };
}

/**
 * Identifie uniquement le tournoi Excel uploade (23 equipes, Mathis/Showshow vs Maxence/Ghezzouz)
 * qui ne compte pas pour le classement annuel.
 */
export function isUploadedNonRankedExcelTournament(
  state: UnifiedTournamentState | null | undefined,
): boolean {
  if (state === null || state === undefined || !state.tournament) {
    return false;
  }
  if (state.tournament.excludeFromAnnualRanking === true) {
    return true;
  }
  if (!Array.isArray(state.teams) || state.teams.length !== 23) {
    return false;
  }
  const hasMathisShowshow = state.teams.some(
    (t) =>
      t.id === "team-f3" ||
      (normalizeComparisonKey(t.player1Name) === "mathis" &&
        normalizeComparisonKey(t.player2Name) === "showshow"),
  );
  const hasMaxenceGhezzouz = state.teams.some(
    (t) =>
      t.id === "team-e4" ||
      (normalizeComparisonKey(t.player1Name) === "maxence" &&
        normalizeComparisonKey(t.player2Name) === "ghezzouz"),
  );
  return hasMathisShowshow && hasMaxenceGhezzouz;
}

/**
 * Si ce tournoi Excel deja uploade est encore sauvegarde sans score de finale (0-0),
 * applique automatiquement le score officiel 1000 / 890 pour Mathis / Showshow
 * et marque `excludeFromAnnualRanking: true`.
 */
export function normalizeUploadedExcelTournamentState(
  state: UnifiedTournamentState,
): UnifiedTournamentState {
  if (!isUploadedNonRankedExcelTournament(state)) {
    return state;
  }

  let changed = state.tournament.excludeFromAnnualRanking !== true;
  const nextMatches = state.matches.map((m) => {
    if (
      m.id === "ko-final-1" &&
      m.phase === "final" &&
      m.scoreTeamA === 0 &&
      m.scoreTeamB === 0 &&
      m.status !== "completed"
    ) {
      changed = true;
      const winnerId = m.teamBId;
      return {
        ...m,
        scoreTeamA: 890,
        scoreTeamB: 1000,
        dealsPlayed: 6,
        deals: makeSyntheticDeals("ko-final-1", 890, 1000),
        isDirectFinalScore: true,
        status: "completed" as const,
        winnerTeamId: winnerId,
        highlightNote:
          "Grande Finale 1000 pts · Vainqueurs Mathis / Showshow (1000 – 890)",
      };
    }
    return m;
  });

  if (!changed) {
    return state;
  }

  const finalMatch = nextMatches.find((m) => m.phase === "final");
  let nextStatus = state.tournament.status;
  if (finalMatch !== undefined && finalMatch.status === "completed") {
    nextStatus = "completed";
  }

  return {
    ...state,
    tournament: {
      ...state.tournament,
      status: nextStatus,
      excludeFromAnnualRanking: true,
      winnerPhotoCaption:
        "Vainqueurs : Mathis / Showshow (1000 – 890 vs Maxence / Ghezzouz)",
    },
    matches: nextMatches,
  };
}
