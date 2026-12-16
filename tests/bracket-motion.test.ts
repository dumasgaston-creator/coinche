import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  advanceDemoBracketMatch,
  computeMatchProgress,
  detectNewlyCompletedMatches,
  findRepechageMatchup,
} from "../src/components/live/bracket-motion.ts";
import { buildDemoBracketMatches } from "../src/components/live/demo-data.ts";

describe("M3 Arbre vivant - logique pure", () => {
  it("calcule la progression et detecte la balle de match a >= 90%", () => {
    const matches = buildDemoBracketMatches();
    const r16Match1 = matches[0];
    assert.ok(r16Match1 !== undefined);

    // 460 / 500 = 92% -> balle de match pour A, pas pour B (420 / 500 = 84%)
    const metrics = computeMatchProgress(r16Match1);
    assert.equal(metrics.percentA, 92);
    assert.equal(metrics.percentB, 84);
    assert.equal(metrics.isMatchPointA, true);
    assert.equal(metrics.isMatchPointB, false);
    assert.equal(metrics.isAnyMatchPoint, true);

    // Match termine apres avancement -> plus de balle de match
    const afterStep = advanceDemoBracketMatch(matches, "demo-r16-1");
    const completedMatch = afterStep.nextMatches[0];
    assert.ok(completedMatch !== undefined);
    const doneMetrics = computeMatchProgress(completedMatch);
    assert.equal(doneMetrics.isAnyMatchPoint, false);
  });

  it("retrouve le duel du repeche par teamId puis par repli sur la derniere tete de serie", () => {
    const matches = buildDemoBracketMatches();

    const exact = findRepechageMatchup(matches, ["demo-4e-d"]);
    assert.ok(exact !== null);
    assert.equal(exact.matchId, "demo-r16-1");
    assert.equal(exact.repechageSide, "b");
    assert.equal(exact.repechageName, "Gaston / Mathis");
    assert.equal(exact.opponentName, "Léo / Martin");

    const fallback = findRepechageMatchup(matches, []);
    assert.ok(fallback !== null);
    assert.equal(fallback.seedRepechage, 16);
    assert.equal(fallback.matchId, "demo-r16-1");
  });

  it("detecte plusieurs fins de matchs simultanees dans un ordre deterministe", () => {
    const before = buildDemoBracketMatches();
    const step1 = advanceDemoBracketMatch(before, "demo-r16-1");
    const step2 = advanceDemoBracketMatch(step1.nextMatches, "demo-r16-4");

    assert.ok(step1.advance !== null);
    assert.ok(step2.advance !== null);

    const detected = detectNewlyCompletedMatches(before, step2.nextMatches);
    assert.equal(detected.length, 2);
    assert.equal(detected[0]?.matchId, "demo-r16-1");
    assert.equal(detected[0]?.nextMatchId, "demo-qf-1");
    assert.equal(detected[0]?.nextMatchSlot, "team_a");
    assert.equal(detected[1]?.matchId, "demo-r16-4");
    assert.equal(detected[1]?.nextMatchId, "demo-qf-2");
    assert.equal(detected[1]?.nextMatchSlot, "team_b");
  });

  it("propage le vainqueur au tour suivant et passe le match suivant en cours des que les 2 slots sont remplis", () => {
    const before = buildDemoBracketMatches();
    const step1 = advanceDemoBracketMatch(before, "demo-r16-1");
    const qf1AfterOne = step1.nextMatches.find((m) => m.node.tempId === "demo-qf-1");
    assert.ok(qf1AfterOne !== undefined);
    assert.equal(qf1AfterOne.node.teamAId, "demo-seed-1");
    assert.equal(qf1AfterOne.status, "pending");

    const step2 = advanceDemoBracketMatch(step1.nextMatches, "demo-r16-2");
    const qf1AfterTwo = step2.nextMatches.find((m) => m.node.tempId === "demo-qf-1");
    assert.ok(qf1AfterTwo !== undefined);
    assert.equal(qf1AfterTwo.node.teamBId, "demo-seed-8");
    assert.equal(qf1AfterTwo.status, "in_progress");
  });
});
