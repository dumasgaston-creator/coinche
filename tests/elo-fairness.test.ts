import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  computeEloMatchDeltas,
  computeMatchKFactor,
} from "../src/lib/casual/elo-engine.ts";

describe("Elo 2v2 Coinche (variance maitrisee, bouclier fort+nul, malus duo de 2 forts)", () => {
  it("est strictement a somme nulle sur un match equilibre entre deux duos", () => {
    const res = computeEloMatchDeltas({
      teamAElo: 1120,
      teamBElo: 1120,
      teamAPlayers: [1120, 1120],
      teamBPlayers: [1120, 1120],
      scoreA: 1000,
      scoreB: 750,
      winnerSide: "team_a",
      isTournament: false,
      isFinal: false,
    });

    assert.equal(res.deltaA, 16);
    assert.equal(res.deltaB, -16);
    assert.equal(res.playerDeltasA[0], 16);
    assert.equal(res.playerDeltasB[0], -16);
  });

  it("fait perdre exactement le meme Elo aux deux coequipiers meme avec un ecart de trophees", () => {
    // 1280 + 920 (moy 1100) perd contre 1050 + 1050 (moy 1050)
    const mixedLoss = computeEloMatchDeltas({
      teamAElo: 1100,
      teamBElo: 1050,
      teamAPlayers: [1280, 920],
      teamBPlayers: [1050, 1050],
      teamAPlayerWins: [8, 1],
      teamBPlayerWins: [3, 3],
      leaderMaxWins: 8,
      scoreA: 760,
      scoreB: 1000,
      winnerSide: "team_b",
      isTournament: false,
      isFinal: false,
    });

    // Egalite stricte entre les 2 coequipiers : zero avantage pr le mieux classe
    assert.equal(mixedLoss.playerDeltasA[0], mixedLoss.playerDeltasA[1]);
    assert.equal(mixedLoss.playerDeltasA[0], mixedLoss.deltaA);
    assert.equal(mixedLoss.deltaA, -mixedLoss.deltaB);
  });

  it("penalise deux forts ensemble contre plus faibles (gain reduit, defaite lourde)", () => {
    // Duo de 2 forts (1250 + 1210 = 1230) vs plus faibles (980 + 960 = 970)
    const stackedWin = computeEloMatchDeltas({
      teamAElo: 1230,
      teamBElo: 970,
      teamAPlayers: [1250, 1210],
      teamBPlayers: [980, 960],
      scoreA: 1020,
      scoreB: 650,
      winnerSide: "team_a",
      isTournament: false,
      isFinal: false,
    });
    assert.ok(stackedWin.playerDeltasA[0] <= 7);

    const stackedLoss = computeEloMatchDeltas({
      teamAElo: 1230,
      teamBElo: 970,
      teamAPlayers: [1250, 1210],
      teamBPlayers: [980, 960],
      scoreA: 750,
      scoreB: 1000,
      winnerSide: "team_b",
      isTournament: false,
      isFinal: false,
    });
    // Perte lourde pour le duo de 2 forts (sanction x1.30)
    assert.ok(stackedLoss.playerDeltasA[0] <= -28);
    assert.ok(stackedLoss.playerDeltasB[0] >= 22);
  });

  it("n'applique aucun malus quand deux forts affrontent deux autres forts", () => {
    const clash = computeEloMatchDeltas({
      teamAElo: 1230,
      teamBElo: 1220,
      teamAPlayers: [1250, 1210],
      teamBPlayers: [1240, 1200],
      scoreA: 1000,
      scoreB: 750,
      winnerSide: "team_a",
      isTournament: false,
      isFinal: false,
    });
    assert.equal(clash.playerDeltasA[0], 16);
    assert.equal(clash.playerDeltasB[0], -16);
  });

  it("se calibre dynamiquement sur les victoires reelles des premiers des le debut de saison", () => {
    // Debut de saison : le 1er a 6 victoires (1065 Elo), le 3e a 5 victoires (1055 Elo), face a des debutants (0-1V, 985 Elo)
    const earlyStackedWin = computeEloMatchDeltas({
      teamAElo: 1060,
      teamBElo: 985,
      teamAPlayers: [1065, 1055],
      teamBPlayers: [990, 980],
      teamAPlayerWins: [6, 5],
      teamBPlayerWins: [1, 0],
      leaderMaxWins: 6,
      scoreA: 1000,
      scoreB: 720,
      winnerSide: "team_a",
      isTournament: false,
      isFinal: false,
    });
    // Gain reduit (x0.70) meme sous 1080 Elo grace au calibrage sur les victoires du leader
    assert.ok(earlyStackedWin.playerDeltasA[0] <= 10);

    const earlyStackedLoss = computeEloMatchDeltas({
      teamAElo: 1060,
      teamBElo: 985,
      teamAPlayers: [1065, 1055],
      teamBPlayers: [990, 980],
      teamAPlayerWins: [6, 5],
      teamBPlayerWins: [1, 0],
      leaderMaxWins: 6,
      scoreA: 720,
      scoreB: 1000,
      winnerSide: "team_b",
      isTournament: false,
      isFinal: false,
    });
    // Sanction amplifiee (x1.30) pour le duo #1 + #3 qui perd contre des debutants
    assert.ok(earlyStackedLoss.playerDeltasA[0] <= -22);
  });

  it("fait evoluer l'Elo en racine carree plafonnee a K=48 au BAR (toujours sous les tournois)", () => {
    assert.equal(
      computeMatchKFactor({ maxScore: 500, isTournament: false, isFinal: false }),
      23,
    );
    assert.equal(
      computeMatchKFactor({ maxScore: 1000, isTournament: false, isFinal: false }),
      32,
    );
    assert.equal(
      computeMatchKFactor({ maxScore: 1500, isTournament: false, isFinal: false }),
      39,
    );
    assert.equal(
      computeMatchKFactor({ maxScore: 2000, isTournament: false, isFinal: false }),
      45,
    );
    assert.equal(
      computeMatchKFactor({ maxScore: 3000, isTournament: false, isFinal: false }),
      48,
    );

    const g1000 = computeEloMatchDeltas({
      teamAElo: 1100,
      teamBElo: 1100,
      scoreA: 1000,
      scoreB: 800,
      winnerSide: "team_a",
      isTournament: false,
      isFinal: false,
    });
    const g2000 = computeEloMatchDeltas({
      teamAElo: 1100,
      teamBElo: 1100,
      scoreA: 2000,
      scoreB: 1600,
      winnerSide: "team_a",
      isTournament: false,
      isFinal: false,
    });
    assert.equal(g1000.deltaA, 16);
    assert.equal(g2000.deltaA, 23);
  });
});
