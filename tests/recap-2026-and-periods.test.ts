import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  filterSeasonDataByPeriod,
  formatFrenchMonthYear,
  getPeriodLabel,
  listAvailableMonthKeys,
} from "../src/lib/casual/period-filter.ts";
import type { CasualGameRecord } from "../src/lib/casual/casual-store.ts";
import type { UnifiedTournamentState } from "../src/lib/tournament/live-store-types.ts";

function makeTournamentState(eventDate: string, withData: boolean): UnifiedTournamentState {
  let rawTeams: Array<Record<string, unknown>> = [];
  let rawMatches: Array<Record<string, unknown>> = [];
  if (withData) {
    rawTeams = [
      {
        id: "t1",
        teamName: "A / B",
        shortCode: "AB",
        promotionLabel: "2A",
        player1Name: "Alice",
        player2Name: "Bob",
        player1LinkedAccount: null,
        player2LinkedAccount: null,
      },
    ];
    rawMatches = [
      {
        id: "m1",
        phase: "pool",
        poolNumber: 1,
        poolLabel: "Poule A",
        roundNumber: 1,
        bracketSlot: null,
        tableNumber: 1,
        teamAId: "t1",
        teamBId: null,
        seedA: 1,
        seedB: null,
        scoreTeamA: 0,
        scoreTeamB: 0,
        targetScore: null,
        maxDeals: 5,
        dealsPlayed: 0,
        deals: [],
        isDirectFinalScore: false,
        status: "bye",
        winnerTeamId: null,
        forfeitTeamId: null,
        lockedByAdmin: false,
        nextMatchId: null,
        nextMatchSlot: null,
        highlightNote: null,
        updatedByRole: null,
        updatedAtLabel: "16h00",
      },
    ];
  }
  return {
    version: 1,
    updatedAt: `${eventDate}T16:00:00.000Z`,
    tournament: {
      id: `t-${eventDate}`,
      title: `Tournoi ${eventDate}`,
      eventDate,
      eventDateLabel: eventDate,
      startsAtLabel: "16h00",
      schoolYear: "2026-2027",
      status: "completed",
      registrationsLocked: true,
      playerScoreEditingEnabled: false,
      roundOf16Threshold: 16,
      dealsPerPoolMatch: 5,
      targetScoreR16: 500,
      targetScoreQf: 600,
      targetScoreSf: 700,
      targetScoreFinal: 1000,
      posterUrl: "/assets/affiche-soiree.jpg",
      posterMimeLabel: "image/jpeg",
      posterSizeLabel: "1 Mo",
    },
    teams: rawTeams,
    pools: [],
    matches: rawMatches,
    alerts: [],
    liveFeed: [],
  } as unknown as UnifiedTournamentState;
}

function makeGame(id: string, dateIso: string, scoreA: number, scoreB: number): CasualGameRecord {
  let winnerSide: "team_a" | "team_b" = "team_a";
  if (scoreB > scoreA) {
    winnerSide = "team_b";
  }
  return {
    id,
    createdAt: dateIso,
    completedAt: dateIso,
    locationLabel: "Au BAR",
    targetScore: 1000,
    teamA: ["Alice", "Bob"],
    teamB: ["Chloe", "Dan"],
    scoreA,
    scoreB,
    deals: [],
    status: "completed",
    winnerSide,
  };
}

describe("Filtrage multi-periodes (Tout cumule / 2027 / 2026 / Mensuel)", () => {
  it("separe proprement 2026, 2027, mensuel et cumule tout en all_time", () => {
    const games: CasualGameRecord[] = [
      makeGame("g-nov-26", "2026-11-12T18:00:00.000Z", 1000, 600),
      makeGame("g-dec-26", "2026-12-18T18:00:00.000Z", 1000, 750),
      makeGame("g-jan-27", "2027-01-01T14:00:00.000Z", 1000, 500),
    ];

    const t2026 = makeTournamentState("2026-12-17", true);
    const emptyActive = makeTournamentState("2027-01-01", false);

    const allTime = filterSeasonDataByPeriod({
      casualGames: games,
      activeTournament: emptyActive,
      archivedSnapshots: [t2026],
      directory: [],
      adjustments: [],
      period: "all_time",
    });
    assert.equal(allTime.casualGames.length, 3);
    assert.equal(allTime.archivedSnapshots.length, 1);

    const only2026 = filterSeasonDataByPeriod({
      casualGames: games,
      activeTournament: emptyActive,
      archivedSnapshots: [t2026],
      directory: [],
      adjustments: [],
      period: "year_2026",
    });
    assert.equal(only2026.casualGames.length, 2);
    assert.equal(only2026.archivedSnapshots.length, 1);

    const only2027 = filterSeasonDataByPeriod({
      casualGames: games,
      activeTournament: emptyActive,
      archivedSnapshots: [t2026],
      directory: [],
      adjustments: [],
      period: "year_2027",
    });
    assert.equal(only2027.casualGames.length, 1);
    assert.equal(only2027.casualGames[0]?.id, "g-jan-27");
    assert.equal(only2027.archivedSnapshots.length, 0);

    const onlyDec26 = filterSeasonDataByPeriod({
      casualGames: games,
      activeTournament: emptyActive,
      archivedSnapshots: [t2026],
      directory: [],
      adjustments: [],
      period: "month",
      monthKey: "2026-12",
    });
    assert.equal(onlyDec26.casualGames.length, 1);
    assert.equal(onlyDec26.casualGames[0]?.id, "g-dec-26");
    assert.equal(onlyDec26.archivedSnapshots.length, 1);

    const only2027Reset = filterSeasonDataByPeriod({
      casualGames: games,
      activeTournament: emptyActive,
      archivedSnapshots: [t2026],
      directory: [],
      adjustments: [],
      period: "year_2027",
      resetDirectoryForCurrentYear: true,
    });
    assert.equal(only2027Reset.casualGames.length, 1);
    assert.equal(only2027Reset.directory.length, 4);

    const months = listAvailableMonthKeys({
      casualGames: games,
      activeTournament: emptyActive,
      archivedSnapshots: [t2026],
      now: new Date(2027, 0, 1, 12, 0, 0),
    });
    assert.deepEqual(months, ["2027-01", "2026-12", "2026-11"]);
    assert.equal(formatFrenchMonthYear("2026-12"), "Décembre 2026");
    assert.equal(getPeriodLabel("all_time"), "Toute la vie · Tout cumulé");
    assert.equal(getPeriodLabel("year_2027"), "Année 2027 (remise à 1000)");
    assert.equal(getPeriodLabel("year_2026"), "Archive 2026 (clôturée)");
  });
});
