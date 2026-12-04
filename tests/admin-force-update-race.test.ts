import { describe, expect, it, vi, beforeEach } from "vitest";
import { createExcelTestTournamentWithHuitiemesState } from "@/lib/tournament/excel-test-tournament";
import {
  UNIFIED_STORE_STORAGE_KEY,
  type UnifiedTournamentState,
} from "@/lib/tournament/live-store-types";

/**
 * Reproduction test (diagnosing-bugs Phase 1 & 2) :
 * Simule l'action exacte de l'Admin sur `/admin` -> `Tables & Arbitrage` :
 * 1. Le serveur Supabase a l'etat initial du tournoi (revision 10, Finale 0-0 en cours).
 * 2. L'admin saisit 890 - 1000, choisit "Termine (Valide)", clique "Enregistrer le score force".
 * 3. `adminForceUpdateMatchInStore` envoie deux mutations reseau concurrentes vers `/api/tournament/state` :
 *    - `admin_replace_state` (gros JSON ~35 Ko)
 *    - `broadcast_special_event` (petit JSON ~300 o, emis par `triggerAutomaticScorePopups`)
 * On verifie qu'a la fin des requetes reseau, le score 890-1000 et le statut "completed"
 * sont bien conserves a la fois dans le store client ET sur le serveur.
 */
describe("Admin force score override persistence & race condition", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("preserves forced score and completed status even when broadcast_special_event responds before admin_replace_state", async () => {
    const storageMap = new Map<string, string>();
    const fakeWindow = {
      localStorage: {
        getItem: (key: string) => storageMap.get(key) ?? null,
        setItem: (key: string, val: string) => {
          storageMap.set(key, val);
        },
        removeItem: (key: string) => {
          storageMap.delete(key);
        },
      },
      dispatchEvent: vi.fn(),
      setTimeout: globalThis.setTimeout.bind(globalThis),
    };
    vi.stubGlobal("window", fakeWindow);
    vi.stubGlobal("CustomEvent", class CustomEvent {
      public readonly type: string;
      constructor(type: string) {
        this.type = type;
      }
    });

    const initialState: UnifiedTournamentState =
      createExcelTestTournamentWithHuitiemesState();
    // Force la finale a etre 0-0 en cours pour reproduire exactement le scenario utilisateur
    const initialWithOpenFinal: UnifiedTournamentState = {
      ...initialState,
      matches: initialState.matches.map((m) => {
        if (m.id === "ko-final-1") {
          return {
            ...m,
            scoreTeamA: 0,
            scoreTeamB: 0,
            status: "in_progress" as const,
            winnerTeamId: null,
          };
        }
        return m;
      }),
    };

    storageMap.set("coincheirb-clean-zero-v5-done", "true");
    storageMap.set(
      UNIFIED_STORE_STORAGE_KEY,
      JSON.stringify(initialWithOpenFinal),
    );

    // Simule le backend `/api/tournament/state` avec une latence reseau realiste :
    // `admin_replace_state` (35 Ko) met 40 ms, `broadcast_special_event` (300 o) met 5 ms.
    let serverRevision = 10;
    let serverState: UnifiedTournamentState = structuredClone(
      initialWithOpenFinal,
    );
    const pendingFetches: Promise<unknown>[] = [];

    const mockFetch = vi.fn((url: string, init?: RequestInit) => {
      const bodyObj = JSON.parse(String(init?.body ?? "{}")) as {
        action: string;
        payload: Record<string, unknown>;
      };

      // Capture la revision lue au debut de la requete (comme readSnapshotRowResilient sur Supabase)
      const readRevision = serverRevision;
      const readState = structuredClone(serverState);
      let delayMs = 5;
      if (bodyObj.action === "admin_replace_state") {
        delayMs = 40;
      }

      const promise = new Promise<Response>((resolve) => {
        setTimeout(() => {
          let nextState = readState;
          if (bodyObj.action === "admin_replace_state") {
            nextState = bodyObj.payload.state as UnifiedTournamentState;
          }
          const nextRev = readRevision + 1;
          serverRevision = nextRev;
          serverState = structuredClone(nextState);

          resolve(
            new Response(
              JSON.stringify({
                mode: "supabase",
                synced: true,
                revision: nextRev,
                state: nextState,
                lastEvent: null,
              }),
              {
                status: 200,
                headers: { "Content-Type": "application/json" },
              },
            ),
          );
        }, delayMs);
      });

      pendingFetches.push(promise);
      return promise;
    });
    vi.stubGlobal("fetch", mockFetch);

    const store = await import("@/lib/tournament/live-store");
    store.setRemoteSyncMode("supabase");

    store.adminForceUpdateMatchInStore({
      matchId: "ko-final-1",
      scoreTeamA: 890,
      scoreTeamB: 1000,
      status: "completed",
      lockedByAdmin: false,
      forfeitTeamId: null,
    });

    await Promise.all(pendingFetches);
    await new Promise((r) => setTimeout(r, 80));

    const clientAfter = store.readUnifiedTournamentState();
    const clientFinal = clientAfter.matches.find((m) => m.id === "ko-final-1");
    const serverFinal = serverState.matches.find((m) => m.id === "ko-final-1");

    expect(clientFinal?.scoreTeamA).toBe(890);
    expect(clientFinal?.scoreTeamB).toBe(1000);
    expect(clientFinal?.status).toBe("completed");
    expect(serverFinal?.scoreTeamA).toBe(890);
    expect(serverFinal?.scoreTeamB).toBe(1000);
    expect(serverFinal?.status).toBe("completed");
  });
});
