import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  evaluateCreatorChallenge,
  evaluatePlayerBadges,
  isCreatorPseudo,
} from "../src/lib/badges/badges-engine.ts";
import type { CasualGameRecord } from "../src/lib/casual/casual-store.ts";

function makeGame(params: {
  id: string;
  at: string;
  teamA: [string, string];
  teamB: [string, string];
  winnerSide: "team_a" | "team_b";
}): CasualGameRecord {
  let scoreA = 600;
  let scoreB = 1000;
  if (params.winnerSide === "team_a") {
    scoreA = 1000;
    scoreB = 600;
  }
  return {
    id: params.id,
    createdAt: params.at,
    completedAt: params.at,
    locationLabel: "Au BAR",
    targetScore: 1000,
    teamA: params.teamA,
    teamB: params.teamB,
    scoreA,
    scoreB,
    deals: [],
    status: "completed",
    winnerSide: params.winnerSide,
  };
}

describe("badges-engine — Creator & Own Creator", () => {
  it("accorde Creator uniquement au compte gastongast", () => {
    assert.equal(isCreatorPseudo("gastongast"), true);
    assert.equal(isCreatorPseudo("GastonGast"), true);
    assert.equal(isCreatorPseudo("mathis"), false);

    const gastonSnap = evaluatePlayerBadges({
      account: { id: "1", pseudo: "gastongast", firstName: "Gaston", schoolYear: "2A" },
      casualGames: [],
      tournamentState: null,
    });
    assert.equal(gastonSnap.isCreator, true);
    assert.equal(gastonSnap.featuredCreatorSlot.definition.id, "creator");
    assert.equal(gastonSnap.featuredCreatorSlot.unlocked, true);

    const otherSnap = evaluatePlayerBadges({
      account: { id: "2", pseudo: "mathis", firstName: "Mathis", schoolYear: "2A" },
      casualGames: [],
      tournamentState: null,
    });
    assert.equal(otherSnap.isCreator, false);
    assert.equal(otherSnap.featuredCreatorSlot.definition.id, "creator");
    assert.equal(otherSnap.featuredCreatorSlot.unlocked, false);
    assert.equal(otherSnap.featuredCreatorSlot.isEmptyCreatorSlot, true);
  });

  it("ne compte pas les parties joue en coequipier avec Gaston et exige 3 victoires de suite", () => {
    const games: CasualGameRecord[] = [
      // Coequipier avec Gaston -> ignore
      makeGame({
        id: "g0",
        at: "2026-11-01T18:00:00Z",
        teamA: ["Mathis", "Gaston"],
        teamB: ["Paul", "Jules"],
        winnerSide: "team_a",
      }),
      // W1 vs Gaston
      makeGame({
        id: "g1",
        at: "2026-11-02T18:00:00Z",
        teamA: ["Mathis", "Showshow"],
        teamB: ["Gaston", "Jules"],
        winnerSide: "team_a",
      }),
      // W2 vs Gaston
      makeGame({
        id: "g2",
        at: "2026-11-03T18:00:00Z",
        teamA: ["Mathis", "Showshow"],
        teamB: ["Gaston", "Jules"],
        winnerSide: "team_a",
      }),
      // L vs Gaston -> casse la serie
      makeGame({
        id: "g3",
        at: "2026-11-04T18:00:00Z",
        teamA: ["Mathis", "Showshow"],
        teamB: ["Gaston", "Jules"],
        winnerSide: "team_b",
      }),
      // W1 nouvelle serie
      makeGame({
        id: "g4",
        at: "2026-11-05T18:00:00Z",
        teamA: ["Gaston", "Jules"],
        teamB: ["Mathis", "Showshow"],
        winnerSide: "team_b",
      }),
    ];

    const res = evaluateCreatorChallenge({
      account: { id: "2", pseudo: "mathis", firstName: "Mathis", schoolYear: "2A" },
      casualGames: games,
      tournamentState: null,
    });
    assert.equal(res.totalMatchesVsCreator, 4);
    assert.equal(res.winsVsCreator, 3);
    assert.equal(res.currentStreakVsCreator, 1);
    assert.equal(res.bestStreakVsCreator, 2);
    assert.equal(res.unlockedOwnCreator, false);
  });

  it("debloque Own Creator a 3 victoires d'affilee et remplace le slot vide Creator", () => {
    const games: CasualGameRecord[] = [
      makeGame({
        id: "m1",
        at: "2026-12-01T19:00:00Z",
        teamA: ["Mathis", "Showshow"],
        teamB: ["Gaston", "Jules"],
        winnerSide: "team_a",
      }),
      makeGame({
        id: "m2",
        at: "2026-12-02T19:00:00Z",
        teamA: ["Gaston", "Jules"],
        teamB: ["Mathis", "Showshow"],
        winnerSide: "team_b",
      }),
      makeGame({
        id: "m3",
        at: "2026-12-03T19:00:00Z",
        teamA: ["Mathis", "Showshow"],
        teamB: ["gastongast", "Jules"],
        winnerSide: "team_a",
      }),
    ];

    const snap = evaluatePlayerBadges({
      account: { id: "2", pseudo: "mathis", firstName: "Mathis", schoolYear: "2A" },
      casualGames: games,
      tournamentState: null,
    });
    assert.equal(snap.creatorChallenge.bestStreakVsCreator, 3);
    assert.equal(snap.creatorChallenge.unlockedOwnCreator, true);
    assert.equal(snap.featuredCreatorSlot.definition.id, "own-creator");
    assert.equal(snap.featuredCreatorSlot.unlocked, true);
    assert.equal(snap.featuredCreatorSlot.replacesCreatorSlot, true);
  });

  it("calcule Max Winstreak, Top 3 du mois et classe les badges faciles en Commun", () => {
    const games: CasualGameRecord[] = [
      makeGame({
        id: "w1",
        at: "2026-12-01T18:00:00Z",
        teamA: ["Alice", "Bob"],
        teamB: ["Paul", "Luc"],
        winnerSide: "team_a",
      }),
      makeGame({
        id: "w2",
        at: "2026-12-02T18:00:00Z",
        teamA: ["Alice", "Bob"],
        teamB: ["Paul", "Luc"],
        winnerSide: "team_a",
      }),
      makeGame({
        id: "w3",
        at: "2026-12-03T18:00:00Z",
        teamA: ["Alice", "Bob"],
        teamB: ["Paul", "Luc"],
        winnerSide: "team_a",
      }),
      makeGame({
        id: "w4",
        at: "2026-12-04T18:00:00Z",
        teamA: ["Alice", "Bob"],
        teamB: ["Paul", "Luc"],
        winnerSide: "team_a",
      }),
      makeGame({
        id: "w5",
        at: "2026-12-05T18:00:00Z",
        teamA: ["Alice", "Bob"],
        teamB: ["Paul", "Luc"],
        winnerSide: "team_a",
      }),
    ];

    const snap = evaluatePlayerBadges({
      account: { id: "9", pseudo: "alice", firstName: "Alice", schoolYear: "2A" },
      casualGames: games,
      tournamentState: null,
    });

    const winstreak5 = snap.badges.find((b) => b.definition.id === "mastery-winstreak");
    const winstreak10 = snap.badges.find((b) => b.definition.id === "mastery-winstreak-10");
    const winstreak20 = snap.badges.find((b) => b.definition.id === "mastery-winstreak-20");
    const top3Month = snap.badges.find((b) => b.definition.id === "monthly-top3");
    const badge2025 = snap.badges.find((b) => b.definition.id === "seniority-2025");
    const ownCreator = snap.badges.find((b) => b.definition.id === "own-creator");

    assert.equal(winstreak5?.unlocked, true);
    assert.equal(winstreak5?.definition.rarity, "rare");
    assert.equal(winstreak10?.unlocked, false);
    assert.equal(winstreak10?.definition.rarity, "epic");
    assert.equal(winstreak20?.unlocked, false);
    assert.equal(winstreak20?.definition.rarity, "legendary");
    assert.equal(top3Month?.unlocked, true);
    assert.equal(badge2025?.definition.rarity, "common");
    assert.equal(ownCreator?.definition.rarity, "legendary");
  });
});
