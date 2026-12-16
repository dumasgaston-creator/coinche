import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { computeEloMatchDeltas } from "../src/lib/casual/elo-engine.ts";

describe("Elo facon Echecs (anti-farming, somme nulle, amorti debutant)", () => {
  it("est strictement a somme nulle des 1000 Elo (fini le farming de trophees a 50% de victoires)", () => {
    const res = computeEloMatchDeltas({
      teamAElo: 1150,
      teamBElo: 1150,
      scoreA: 1000,
      scoreB: 750,
      winnerSide: "team_a",
      isTournament: false,
      isFinal: false,
    });

    assert.equal(res.countsWinLoss, true);
    assert.equal(res.deltaA, 16);
    assert.equal(res.deltaB, -16);
    assert.equal(res.deltaA + res.deltaB, 0);
  });

  it("empeche les forts de farmer les faibles et sanctionne lourdement les contre-performances", () => {
    // 1400 bat 1000 meme par ecrasement -> gain minime (3-4 pts max)
    const strongWins = computeEloMatchDeltas({
      teamAElo: 1400,
      teamBElo: 1000,
      scoreA: 1050,
      scoreB: 300,
      winnerSide: "team_a",
      isTournament: false,
      isFinal: false,
    });
    assert.ok(strongWins.deltaA <= 4);

    // 1400 perd contre 1000 -> grosse sanction (-29 a -33 au bar)
    const strongLoses = computeEloMatchDeltas({
      teamAElo: 1400,
      teamBElo: 1000,
      scoreA: 720,
      scoreB: 1000,
      winnerSide: "team_b",
      isTournament: false,
      isFinal: false,
    });
    assert.ok(strongLoses.deltaA <= -28);
    assert.equal(strongLoses.deltaB, Math.abs(strongLoses.deltaA));
  });

  it("garde un amorti -25% uniquement pour les debutants sous 1000 Elo", () => {
    const res = computeEloMatchDeltas({
      teamAElo: 1000,
      teamBElo: 900,
      scoreA: 1000,
      scoreB: 750,
      winnerSide: "team_a",
      isTournament: false,
      isFinal: false,
    });
    // Perdant < 1000 perd moins que le gain du gagnant
    assert.ok(Math.abs(res.deltaB) < res.deltaA);
  });
});
