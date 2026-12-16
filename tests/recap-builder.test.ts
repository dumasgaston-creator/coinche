import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  buildDemoEveningRecapPayload,
  computeAnnualRankingDeltas,
} from "../src/lib/recap/recap-builder.ts";

describe("M6 Recap de la soiree - logique & RLS", () => {
  it("calcule exactement les deltas de rang ↑ et ↓ entre avant et apres la soiree", () => {
    const before = [
      { playerId: "p1", displayName: "Manon B.", rank: 1, points: 1400 },
      { playerId: "p2", displayName: "Léo D.", rank: 3, points: 1300 },
      { playerId: "p3", displayName: "Paul R.", rank: 2, points: 1350 },
    ];
    const after = [
      { playerId: "p2", displayName: "Léo D.", rank: 1, points: 1600 },
      { playerId: "p1", displayName: "Manon B.", rank: 2, points: 1450 },
      { playerId: "p3", displayName: "Paul R.", rank: 3, points: 1390 },
    ];

    const result = computeAnnualRankingDeltas(before, after, ["Léo"], 10);
    assert.equal(result.length, 3);
    // Leo passe de #3 a #1 -> delta = +2 (↑)
    assert.equal(result[0]?.playerId, "p2");
    assert.equal(result[0]?.rankDelta, 2);
    assert.equal(result[0]?.isChampionTonight, true);
    // Manon passe de #1 a #2 -> delta = -1 (↓)
    assert.equal(result[1]?.playerId, "p1");
    assert.equal(result[1]?.rankDelta, -1);
    assert.equal(result[1]?.isChampionTonight, false);
  });

  it("genere le payload complet avec parcours champion, arbre compact et parcours perso par code", () => {
    const generic = buildDemoEveningRecapPayload();
    assert.equal(generic.personalJourney, null);
    assert.equal(generic.annualTop10.length, 10);
    assert.equal(generic.championPath.length, 5);
    assert.equal(generic.compactBracket.length, 3);

    const personal = buildDemoEveningRecapPayload({ teamCode: "ATOUT" });
    assert.ok(personal.personalJourney !== null);
    assert.equal(personal.personalJourney.teamName, "Atout Maître");
    assert.equal(personal.personalJourney.annualRankAfter, 1);
  });

  it("verifie que la migration 0004 active RLS et n'ouvre aucune policy d'ecriture publique", () => {
    const sqlPath = path.resolve(
      process.cwd(),
      "supabase/migrations/202612160004_annual_ranking_snapshots_and_recap.sql",
    );
    const sql = fs.readFileSync(sqlPath, "utf8").toLowerCase();
    assert.ok(sql.includes("annual_ranking_snapshots enable row level security"));
    assert.ok(sql.includes("evening_recap_cache enable row level security"));
    assert.equal(sql.includes("for insert"), false);
    assert.equal(sql.includes("for update"), false);
    assert.equal(sql.includes("for delete"), false);
  });
});
