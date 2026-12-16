import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildDemoFinalPayload,
  buildDemoSemifinalsPayload,
  buildDemoVerdictPayload,
  resolveFinalPayload,
  resolveSemifinalsPayload,
  resolveVerdictPayload,
} from "../src/components/live/moments/moment-payloads.ts";
import { buildDemoTournamentSnapshot } from "../src/components/live/demo-data.ts";

describe("Moments M1, M4, M5 - payloads reels et demo", () => {
  it("genere M1 Verdict demo avec 5 poules de 4 et exactement 16 qualifies", () => {
    const verdict = buildDemoVerdictPayload();
    assert.equal(verdict.pools.length, 5);
    assert.equal(verdict.totalQualifiedCount, 16);
    assert.equal(verdict.wildcardIds.length, 1);
    assert.equal(verdict.wildcardIds[0], "demo-4e-d");
    assert.equal(verdict.isDemoData, true);
  });

  it("bascule automatiquement en demo si le snapshot reel est vide", () => {
    const emptySnapshot = buildDemoTournamentSnapshot();
    const verdict = resolveVerdictPayload(emptySnapshot);
    const semis = resolveSemifinalsPayload(emptySnapshot);
    const finale = resolveFinalPayload(emptySnapshot);

    assert.equal(verdict.isDemoData, true);
    assert.equal(semis.isDemoData, true);
    assert.equal(semis.duels.length, 2);
    assert.equal(semis.duels[0]?.targetScore, 700);
    assert.equal(finale.isDemoData, true);
    assert.equal(finale.duel.targetScore, 1000);
  });

  it("genere M4 Demies avec 2 duels en 700 pts et parcours complet", () => {
    const semis = buildDemoSemifinalsPayload();
    assert.equal(semis.duels.length, 2);
    assert.equal(semis.duels[0]?.targetScore, 700);
    assert.equal(semis.duels[1]?.targetScore, 700);
    assert.ok((semis.duels[0]?.teamA.pointsScored ?? 0) > 0);
  });

  it("genere M5 Finale en mode intro 1000 pts ou mode champion avec stats", () => {
    const intro = buildDemoFinalPayload("intro");
    assert.equal(intro.mode, "intro");
    assert.equal(intro.duel.winnerSide, null);
    assert.equal(intro.duel.targetScore, 1000);

    const champ = buildDemoFinalPayload("champion");
    assert.equal(champ.mode, "champion");
    assert.equal(champ.duel.winnerSide, "a");
    assert.ok(champ.winnerPhotoUrl.length > 0);
    assert.ok(champ.stats.totalPointsScored > 1000);
  });
});
