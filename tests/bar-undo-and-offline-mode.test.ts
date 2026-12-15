import { describe, expect, it, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import {
  applyDealToCasualGame,
  bumpCasualGameRevision,
  computeCombinedAnnualLeaderboard,
  getEffectiveCasualGameRevision,
  mergeRemoteCasualGameWithLocal,
  type CasualGameRecord,
} from "@/lib/casual/casual-store";
import { createDefaultUnifiedTournamentState } from "@/lib/tournament/live-store-types";

vi.mock("server-only", () => ({}));

function makeBaseBarGame(): CasualGameRecord {
  return {
    id: "casual-bar-test-1",
    createdAt: "2026-12-10T18:00:00.000Z",
    completedAt: null,
    locationLabel: "Au BAR",
    targetScore: 1000,
    teamA: ["Gaston", "Jules"],
    teamB: ["Mathis", "Showshow"],
    scoreA: 0,
    scoreB: 0,
    deals: [],
    status: "in_progress",
    winnerSide: null,
    createdByPseudo: "Gaston",
    disputeStatus: null,
    disputeBy: null,
    disputeReason: null,
    disputeAt: null,
    revision: 1,
    updatedAt: "2026-12-10T18:00:00.000Z",
    localOnly: false,
  };
}

function simulateUndoLastDeal(game: CasualGameRecord): CasualGameRecord {
  if (game.deals.length === 0) {
    return game;
  }
  const nextDeals = game.deals.slice(0, game.deals.length - 1);
  let sumA = 0;
  let sumB = 0;
  for (const d of nextDeals) {
    sumA += d.pointsTeamA;
    sumB += d.pointsTeamB;
  }
  return {
    ...game,
    deals: nextDeals,
    scoreA: sumA,
    scoreB: sumB,
    status: "in_progress",
    winnerSide: null,
    completedAt: null,
    revision: bumpCasualGameRevision(game),
    updatedAt: new Date(Date.now() + 1000).toISOString(),
  };
}

describe("BAR undo deal non-resurrection & offline local mode", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("increments revision on undo and prevents stale remote GET from resurrecting undone deals", () => {
    let game = makeBaseBarGame();
    game = applyDealToCasualGame(game, 120, 0, null);
    game = applyDealToCasualGame(game, 0, 160, null);
    const beforeUndo = applyDealToCasualGame(game, 250, 0, "capot");

    expect(beforeUndo.deals.length).toBe(3);
    expect(beforeUndo.scoreA).toBe(370);
    expect(getEffectiveCasualGameRevision(beforeUndo)).toBe(4);

    const afterUndo = simulateUndoLastDeal(beforeUndo);
    expect(afterUndo.deals.length).toBe(2);
    expect(afterUndo.scoreA).toBe(120);
    expect(afterUndo.scoreB).toBe(160);
    expect(getEffectiveCasualGameRevision(afterUndo)).toBe(5);

    // 1. GET en vol sur le meme telephone avec l'ancienne version (3 donnes, rev 4) -> ne doit PAS ecraser l'annulation
    const mergeOnPhoneA = mergeRemoteCasualGameWithLocal(afterUndo, beforeUndo);
    expect(mergeOnPhoneA.chosen.deals.length).toBe(2);
    expect(mergeOnPhoneA.chosen.scoreA).toBe(120);
    expect(mergeOnPhoneA.shouldPushLocal).toBe(true);

    // 2. Un 2e telephone qui avait encore les 3 donnes (rev 4) recoit l'annulation (rev 5) -> adopte les 2 donnes au lieu de ressusciter la 3e
    const mergeOnPhoneB = mergeRemoteCasualGameWithLocal(beforeUndo, afterUndo);
    expect(mergeOnPhoneB.chosen.deals.length).toBe(2);
    expect(mergeOnPhoneB.chosen.scoreA).toBe(120);
    expect(mergeOnPhoneB.shouldPushLocal).toBe(false);
  });

  it("reopens an auto-completed game on undo and keeps it in_progress against stale completed snapshot", () => {
    let game = makeBaseBarGame();
    game = applyDealToCasualGame(game, 600, 0, null);
    const completedGame = applyDealToCasualGame(game, 500, 0, "generale");

    expect(completedGame.status).toBe("completed");
    expect(completedGame.winnerSide).toBe("team_a");

    const reopened = simulateUndoLastDeal(completedGame);
    expect(reopened.status).toBe("in_progress");
    expect(reopened.winnerSide).toBeNull();
    expect(reopened.scoreA).toBe(600);
    expect(reopened.deals.length).toBe(1);

    const merged = mergeRemoteCasualGameWithLocal(reopened, completedGame);
    expect(merged.chosen.status).toBe("in_progress");
    expect(merged.chosen.deals.length).toBe(1);
    expect(merged.shouldPushLocal).toBe(true);
  });

  it("blocks out-of-order stale POST on /api/casual/sync from resurrecting an undone deal and ignores localOnly games", async () => {
    let game = makeBaseBarGame();
    game = applyDealToCasualGame(game, 120, 0, null);
    const rev3WithTwoDeals = applyDealToCasualGame(game, 160, 0, null);
    const rev4AfterUndo = simulateUndoLastDeal(rev3WithTwoDeals);

    let remoteSnapshotState: Record<string, unknown> = {
      directory: [],
      games: [],
      archivedTournaments: [],
      adjustments: [],
      feedbackIdeas: [],
      communityMemes: [],
      playerWarnings: [],
      resetAt: "2026-12-10T17:00:00.000Z",
    };

    vi.doMock("@/lib/supabase/vault-fallback", () => ({
      readSnapshotRowResilient: vi.fn(async () => ({
        id: "casual-annual-season",
        revision: 1,
        state_json: structuredClone(remoteSnapshotState),
        last_event_json: null,
        updated_at: new Date().toISOString(),
      })),
      writeSnapshotRowResilient: vi.fn(
        async (row: { state_json: Record<string, unknown> }) => {
          remoteSnapshotState = structuredClone(row.state_json);
          return true;
        },
      ),
      loadAllClubAccountsResilient: vi.fn(async () => []),
    }));

    vi.doMock("@/lib/auth/session", () => ({
      getAdminSessionFromCookie: vi.fn(async () => null),
      getClubAccountFromCookie: vi.fn(async () => null),
    }));

    vi.doMock("@/lib/security/http", () => ({
      assertTrustedMutationOrigin: vi.fn(() => undefined),
      buildSafeErrorResponse: vi.fn((err: unknown) => {
        throw err;
      }),
      getHashedRequestClientKey: vi.fn(() => "test-client-key"),
    }));

    vi.doMock("@/lib/security/rate-limit", () => ({
      checkServerRateLimit: vi.fn(async () => ({
        allowed: true,
        remaining: 100,
        retryAfterSeconds: 0,
      })),
    }));

    const casualSyncRoute = await import("@/app/api/casual/sync/route");

    // 1. L'annulation (rev 4, 1 donne) arrive en premier
    const undoReq = new NextRequest("http://localhost:3000/api/casual/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "upsert_game",
        game: rev4AfterUndo,
      }),
    });
    const undoRes = await casualSyncRoute.POST(undoReq);
    expect(undoRes.status).toBe(200);

    // 2. Un POST precedent en retard (rev 3, 2 donnes) arrive apres -> doit etre ignore
    const staleReq = new NextRequest("http://localhost:3000/api/casual/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "upsert_game",
        game: rev3WithTwoDeals,
      }),
    });
    const staleRes = await casualSyncRoute.POST(staleReq);
    expect(staleRes.status).toBe(200);
    const staleJson = (await staleRes.json()) as {
      ok: boolean;
      game: CasualGameRecord;
    };
    expect(staleJson.game.deals.length).toBe(1);
    expect(staleJson.game.scoreA).toBe(120);

    // 3. Une partie localOnly envoyee par erreur ne doit pas etre sauvegardee sur le serveur
    const localOnlyGame: CasualGameRecord = {
      ...makeBaseBarGame(),
      id: "local-offline-counter-99",
      localOnly: true,
    };
    const localReq = new NextRequest("http://localhost:3000/api/casual/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "upsert_game",
        game: localOnlyGame,
      }),
    });
    const localRes = await casualSyncRoute.POST(localReq);
    expect(localRes.status).toBe(200);
    const savedGames = remoteSnapshotState.games as CasualGameRecord[];
    expect(savedGames.some((g) => g.id === localOnlyGame.id)).toBe(false);
  });

  it("excludes localOnly offline games from annual Elo leaderboard", () => {
    let localGame: CasualGameRecord = {
      ...makeBaseBarGame(),
      id: "local-1",
      teamA: ["Nous", "J2"],
      teamB: ["Eux", "J4"],
      localOnly: true,
    };
    localGame = applyDealToCasualGame(localGame, 1000, 0, null);

    const board = computeCombinedAnnualLeaderboard(
      [localGame],
      createDefaultUnifiedTournamentState(),
      [],
    );
    expect(board.length).toBe(0);
  });
});
