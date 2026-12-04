import { describe, expect, it, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import type { CasualGameRecord } from "@/lib/casual/casual-store";

vi.mock("server-only", () => ({}));

function createDisputedGameFixture(): CasualGameRecord {
  return {
    id: "casual-disputed-1",
    createdAt: "2026-12-04T10:05:00.000Z",
    completedAt: "2026-12-04T10:20:00.000Z",
    locationLabel: "Au BAR",
    targetScore: 1000,
    teamA: ["Gaston", "Jules"],
    teamB: ["Mathis", "Showshow"],
    scoreA: 1000,
    scoreB: 400,
    deals: [
      {
        id: "d1",
        dealNumber: 1,
        pointsTeamA: 1000,
        pointsTeamB: 400,
        specialTag: null,
      },
    ],
    status: "completed",
    winnerSide: "team_a",
    createdByPseudo: "Gaston",
    disputeStatus: "open",
    disputeBy: "Mathis",
    disputeReason: "Erreur de points sur cette donne",
    disputeAt: "2026-12-04T10:21:00.000Z",
    disputeDealNumber: 1,
  };
}

describe("Admin dispute resolution & score edit persistence bugs", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("re-reads latest Supabase state before saving so a game reported via another route is found and updated", async () => {
    let remoteSnapshotState: Record<string, unknown> = {
      directory: [],
      games: [],
      archivedTournaments: [],
      adjustments: [],
      feedbackIdeas: [],
      communityMemes: [],
      playerWarnings: [],
      resetAt: "2026-12-04T10:00:00.000Z",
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
    }));

    const persistence = await import("@/lib/casual/season-persistence");

    const initial = await persistence.loadPersistedSeasonState();
    expect(initial.games.length).toBe(0);

    const disputedGame = createDisputedGameFixture();
    remoteSnapshotState = {
      ...remoteSnapshotState,
      games: [disputedGame],
    };

    let foundOnSave = false;
    const updated = await persistence.savePersistedSeasonState(
      ({ games, markAdminPurge }) => {
        const existing = games.get(disputedGame.id);
        if (existing !== undefined) {
          foundOnSave = true;
          games.set(disputedGame.id, {
            ...existing,
            scoreA: 720,
            scoreB: 840,
            winnerSide: "team_b",
            disputeStatus: "resolved",
            adminEditedAt: "2026-12-04T10:25:00.000Z",
          });
          markAdminPurge();
        }
      },
    );

    expect(foundOnSave).toBe(true);
    const savedGame = updated.games.find((g) => g.id === disputedGame.id);
    expect(savedGame?.scoreA).toBe(720);
    expect(savedGame?.scoreB).toBe(840);
    expect(savedGame?.disputeStatus).toBe("resolved");
  });

  it("persists edit_casual_game_scores and resolve_dispute via /api/admin/manage and blocks stale client sync from reverting them", async () => {
    const disputedGame = createDisputedGameFixture();
    let remoteSnapshotState: Record<string, unknown> = {
      directory: [],
      games: [disputedGame],
      archivedTournaments: [],
      adjustments: [],
      feedbackIdeas: [],
      communityMemes: [],
      playerWarnings: [],
      resetAt: "2026-12-04T10:21:00.000Z",
    };

    vi.doMock("@/lib/supabase/vault-fallback", () => ({
      readSnapshotRowResilient: vi.fn(async () => ({
        id: "casual-annual-season",
        revision: 2,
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
      deleteClubAccountByIdResilient: vi.fn(async () => undefined),
      updateClubAccountPasswordByIdResilient: vi.fn(async () => undefined),
    }));

    vi.doMock("@/lib/auth/guards", () => ({
      requireAdmin: vi.fn(async () => ({
        id: "admin-1",
        displayName: "Bureau",
        role: "admin",
        schoolYear: "2026-2027",
      })),
    }));

    vi.doMock("@/lib/auth/session", () => ({
      getAdminSessionFromCookie: vi.fn(async () => null),
      getClubAccountFromCookie: vi.fn(async () => ({
        id: "player-1",
        pseudo: "Gaston",
        firstName: "Gaston",
        schoolYear: "2A",
      })),
      hashPassword: vi.fn(async () => "hashed"),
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

    const adminManageRoute = await import("@/app/api/admin/manage/route");
    const casualSyncRoute = await import("@/app/api/casual/sync/route");

    // 1. L'admin modifie le score et resout le signalement
    const editReq = new NextRequest("http://localhost:3000/api/admin/manage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "edit_casual_game_scores",
        gameId: disputedGame.id,
        scoreA: 720,
        scoreB: 840,
        deals: [
          {
            id: "d1",
            dealNumber: 1,
            pointsTeamA: 720,
            pointsTeamB: 840,
            specialTag: null,
          },
        ],
        resolveDispute: true,
      }),
    });

    const editRes = await adminManageRoute.POST(editReq);
    expect(editRes.status).toBe(200);
    const editJson = (await editRes.json()) as {
      ok: boolean;
      season: { games: CasualGameRecord[] };
    };
    const editedGame = editJson.season.games.find(
      (g) => g.id === disputedGame.id,
    );
    expect(editedGame?.scoreA).toBe(720);
    expect(editedGame?.scoreB).toBe(840);
    expect(editedGame?.winnerSide).toBe("team_b");
    expect(editedGame?.disputeStatus).toBe("resolved");
    expect(typeof editedGame?.adminEditedAt).toBe("string");

    // 2. Un navigateur joueur avec une copie perimee renvoie l'ancien score (1000-400) + signalement ouvert
    const staleSyncReq = new NextRequest("http://localhost:3000/api/casual/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "upsert_game",
        game: disputedGame,
      }),
    });

    const staleSyncRes = await casualSyncRoute.POST(staleSyncReq);
    expect(staleSyncRes.status).toBe(200);
    const staleSyncJson = (await staleSyncRes.json()) as {
      ok: boolean;
      game: CasualGameRecord;
    };
    expect(staleSyncJson.game.scoreA).toBe(720);
    expect(staleSyncJson.game.scoreB).toBe(840);
    expect(staleSyncJson.game.disputeStatus).toBe("resolved");

    // 3. Un nouveau signalement authentique (posterieur a adminEditedAt) conserve les scores corriges par l'admin
    const futureDisputeAt = new Date(Date.now() + 60_000).toISOString();
    const newDisputeReq = new NextRequest("http://localhost:3000/api/casual/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "upsert_game",
        game: {
          ...disputedGame,
          disputeStatus: "open",
          disputeAt: futureDisputeAt,
          disputeReason: "Nouveau signalement legitime",
        },
      }),
    });

    const newDisputeRes = await casualSyncRoute.POST(newDisputeReq);
    expect(newDisputeRes.status).toBe(200);
    const newDisputeJson = (await newDisputeRes.json()) as {
      ok: boolean;
      game: CasualGameRecord;
    };
    expect(newDisputeJson.game.scoreA).toBe(720);
    expect(newDisputeJson.game.scoreB).toBe(840);
    expect(newDisputeJson.game.disputeStatus).toBe("open");

    // 4. L'admin clique ensuite "Clore signalement" -> repasse bien en "resolved" avec un nouveau adminEditedAt
    const resolveReq = new NextRequest("http://localhost:3000/api/admin/manage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "resolve_dispute",
        gameId: disputedGame.id,
      }),
    });

    const resolveRes = await adminManageRoute.POST(resolveReq);
    expect(resolveRes.status).toBe(200);
    const resolveJson = (await resolveRes.json()) as {
      ok: boolean;
      season: { games: CasualGameRecord[] };
    };
    const resolvedGame = resolveJson.season.games.find(
      (g) => g.id === disputedGame.id,
    );
    expect(resolvedGame?.disputeStatus).toBe("resolved");
    expect(resolvedGame?.scoreA).toBe(720);
    expect(resolvedGame?.scoreB).toBe(840);
  });
});
