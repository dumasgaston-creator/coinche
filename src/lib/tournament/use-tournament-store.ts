"use client";

import { useEffect, useMemo, useState } from "react";
import {
  UNIFIED_BROADCAST_CHANNEL,
  UNIFIED_LOCAL_EVENT_NAME,
  UNIFIED_STORE_STORAGE_KEY,
} from "@/lib/tournament/live-store-types";
import {
  createDefaultUnifiedTournamentState,
  deriveTournamentViews,
  getRemoteSyncMeta,
  hydrateUnifiedStateFromRemote,
  readUnifiedTournamentState,
  setRemoteSyncMode,
  type DerivedTournamentSummary,
  type UnifiedTournamentState,
} from "@/lib/tournament/live-store";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";
import {
  OFFLINE_MODE_EVENT,
  isNetworkSyncDisabled,
} from "@/lib/offline/offline-mode";

interface RemoteStateResponse {
  mode?: "supabase" | "local_fallback";
  revision?: number;
  state?: UnifiedTournamentState | null;
  lastEvent?: unknown;
}

function hasPublicSupabaseBrowserEnv(): boolean {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (url === undefined || anon === undefined) {
    return false;
  }
  if (url.length < 16 || anon.length < 20 || url.includes("your-project-ref")) {
    return false;
  }
  return true;
}

// On ouvre le WebSocket temps reel seulement si un tournoi tourne OU sur /live & /admin (eco batterie sur le BAR)
function shouldKeepRealtimeWebsocketOpen(state: UnifiedTournamentState): boolean {
  if (typeof window === "undefined" || isNetworkSyncDisabled()) {
    return false;
  }
  const path = window.location.pathname;
  if (path.startsWith("/live") || path.startsWith("/admin")) {
    return true;
  }
  return state.teams.length > 0;
}

// Coordinateur unique partage entre tous les composants montes (1 seule connexion au lieu de 3)
let activeTournamentSubscribers = 0;
let tournamentListenersAttached = false;
let sharedTournamentState: UnifiedTournamentState =
  createDefaultUnifiedTournamentState();
let sharedSyncMode: "supabase" | "local" = "local";
let sharedSyncRevision = 0;
let sharedTournamentChannel: BroadcastChannel | null = null;
let sharedPollTimer: number | null = null;
let sharedRealtimeConnected = false;
let sharedCleanupSupabase: (() => void) | null = null;
let sharedFetchInFlight: Promise<"supabase" | "local"> | null = null;
let sharedLastFetchMs = 0;

const tournamentSubscribers = new Set<() => void>();

function notifyTournamentSubscribers(): void {
  for (const cb of tournamentSubscribers) {
    cb();
  }
}

function syncTournamentFromStorage(): void {
  sharedTournamentState = readUnifiedTournamentState();
  const meta = getRemoteSyncMeta();
  sharedSyncMode = meta.syncMode;
  sharedSyncRevision = meta.revision;
  notifyTournamentSubscribers();
}

function tearDownTournamentNetwork(): void {
  if (sharedPollTimer !== null) {
    window.clearInterval(sharedPollTimer);
    sharedPollTimer = null;
  }
  if (sharedCleanupSupabase !== null) {
    sharedCleanupSupabase();
    sharedCleanupSupabase = null;
  }
  sharedRealtimeConnected = false;
}

function ensureSupabaseRealtimeIfNeeded(): void {
  if (sharedSyncMode !== "supabase" || isNetworkSyncDisabled()) {
    if (sharedCleanupSupabase !== null) {
      sharedCleanupSupabase();
      sharedCleanupSupabase = null;
    }
    return;
  }
  const wantWs = shouldKeepRealtimeWebsocketOpen(sharedTournamentState);
  if (!wantWs) {
    if (sharedCleanupSupabase !== null) {
      sharedCleanupSupabase();
      sharedCleanupSupabase = null;
    }
    return;
  }
  if (sharedCleanupSupabase !== null || !hasPublicSupabaseBrowserEnv()) {
    return;
  }
  try {
    const client = createSupabaseBrowserClient();
    const rtChannel = client
      .channel("coincheirb-live-snapshot-sync")
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "tournament_live_snapshots",
          filter: "id=eq.active-tournament",
        },
        (payload) => {
          if (isNetworkSyncDisabled()) {
            return;
          }
          const nextRow = payload.new as {
            revision?: number;
            state_json?: UnifiedTournamentState;
            last_event_json?: unknown;
          } | null;
          if (nextRow === null || typeof nextRow !== "object") {
            return;
          }
          const nextRev = Number(nextRow.revision) || 0;
          hydrateUnifiedStateFromRemote({
            state: nextRow.state_json ?? null,
            revision: nextRev,
            lastEvent: nextRow.last_event_json ?? null,
            mode: "supabase",
          });
          syncTournamentFromStorage();
        },
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          sharedRealtimeConnected = true;
        } else if (
          status === "CHANNEL_ERROR" ||
          status === "TIMED_OUT" ||
          status === "CLOSED"
        ) {
          sharedRealtimeConnected = false;
        }
      });

    sharedCleanupSupabase = () => {
      sharedRealtimeConnected = false;
      void client.removeChannel(rtChannel);
    };
  } catch {
    sharedRealtimeConnected = false;
  }
}

async function fetchRemoteTournamentSnapshot(
  force: boolean,
): Promise<"supabase" | "local"> {
  if (typeof window === "undefined" || isNetworkSyncDisabled()) {
    return "local";
  }
  const now = Date.now();
  if (!force && now - sharedLastFetchMs < 15_000) {
    return sharedSyncMode;
  }
  if (sharedFetchInFlight !== null) {
    return sharedFetchInFlight;
  }

  sharedLastFetchMs = now;
  sharedFetchInFlight = (async () => {
    try {
      const res = await fetch("/api/tournament/state", {
        method: "GET",
        cache: "no-store",
      });
      if (!res.ok || isNetworkSyncDisabled()) {
        return "local";
      }
      const data = (await res.json()) as RemoteStateResponse;
      if (isNetworkSyncDisabled()) {
        return "local";
      }
      if (data.mode === "supabase") {
        setRemoteSyncMode("supabase");
        sharedSyncMode = "supabase";
        let rev = 0;
        if (typeof data.revision === "number") {
          rev = data.revision;
        }
        if (data.state !== undefined && data.state !== null) {
          hydrateUnifiedStateFromRemote({
            state: data.state,
            revision: rev,
            lastEvent: data.lastEvent,
            mode: "supabase",
          });
          sharedTournamentState = readUnifiedTournamentState();
        }
        sharedSyncRevision = getRemoteSyncMeta().revision;
        notifyTournamentSubscribers();
        ensureSupabaseRealtimeIfNeeded();
        return "supabase";
      }
      setRemoteSyncMode("local");
      sharedSyncMode = "local";
      notifyTournamentSubscribers();
      return "local";
    } catch {
      return "local";
    } finally {
      sharedFetchInFlight = null;
    }
  })();

  return sharedFetchInFlight;
}

function startTournamentNetworkSync(): void {
  if (typeof window === "undefined" || isNetworkSyncDisabled()) {
    tearDownTournamentNetwork();
    return;
  }

  void fetchRemoteTournamentSnapshot(false).then((detectedMode) => {
    if (
      activeTournamentSubscribers === 0 ||
      detectedMode !== "supabase" ||
      isNetworkSyncDisabled()
    ) {
      return;
    }
    ensureSupabaseRealtimeIfNeeded();

    if (sharedPollTimer === null) {
      let ticksSinceFetch = 0;
      sharedPollTimer = window.setInterval(() => {
        if (document.visibilityState !== "visible" || isNetworkSyncDisabled()) {
          return;
        }
        ticksSinceFetch += 1;
        const needFastPoll =
          shouldKeepRealtimeWebsocketOpen(sharedTournamentState) &&
          !sharedRealtimeConnected;
        // Si tournoi actif sans WS -> 30s ; sinon filet de secu leger toutes les 90s
        if ((needFastPoll && ticksSinceFetch >= 1) || ticksSinceFetch >= 3) {
          ticksSinceFetch = 0;
          void fetchRemoteTournamentSnapshot(false);
        }
      }, 30_000);
    }
  });
}

const onTournamentStorageEvent = (event: StorageEvent) => {
  if (event.key === null || event.key === UNIFIED_STORE_STORAGE_KEY) {
    syncTournamentFromStorage();
  }
};

const onTournamentVisibilityChange = () => {
  if (document.visibilityState === "visible" && !isNetworkSyncDisabled()) {
    void fetchRemoteTournamentSnapshot(false);
  }
};

const onTournamentNetworkModeChange = () => {
  if (isNetworkSyncDisabled()) {
    tearDownTournamentNetwork();
  } else {
    startTournamentNetworkSync();
  }
};

function retainTournamentCoordinator(): void {
  activeTournamentSubscribers += 1;
  if (tournamentListenersAttached || typeof window === "undefined") {
    return;
  }
  tournamentListenersAttached = true;

  syncTournamentFromStorage();
  window.addEventListener(UNIFIED_LOCAL_EVENT_NAME, syncTournamentFromStorage);
  window.addEventListener("storage", onTournamentStorageEvent);
  document.addEventListener("visibilitychange", onTournamentVisibilityChange);
  window.addEventListener(OFFLINE_MODE_EVENT, onTournamentNetworkModeChange);
  window.addEventListener("online", onTournamentNetworkModeChange);
  window.addEventListener("offline", onTournamentNetworkModeChange);

  if ("BroadcastChannel" in window) {
    try {
      sharedTournamentChannel = new BroadcastChannel(UNIFIED_BROADCAST_CHANNEL);
      sharedTournamentChannel.onmessage = (msg: MessageEvent<unknown>) => {
        if (
          typeof msg.data === "object" &&
          msg.data !== null &&
          "kind" in msg.data &&
          (msg.data as { kind: unknown }).kind === "tournament_state_sync"
        ) {
          syncTournamentFromStorage();
        }
      };
    } catch {
      sharedTournamentChannel = null;
    }
  }

  startTournamentNetworkSync();
}

function releaseTournamentCoordinator(): void {
  activeTournamentSubscribers = Math.max(0, activeTournamentSubscribers - 1);
  if (
    activeTournamentSubscribers > 0 ||
    !tournamentListenersAttached ||
    typeof window === "undefined"
  ) {
    return;
  }
  tournamentListenersAttached = false;
  tearDownTournamentNetwork();
  window.removeEventListener(
    UNIFIED_LOCAL_EVENT_NAME,
    syncTournamentFromStorage,
  );
  window.removeEventListener("storage", onTournamentStorageEvent);
  document.removeEventListener(
    "visibilitychange",
    onTournamentVisibilityChange,
  );
  window.removeEventListener(OFFLINE_MODE_EVENT, onTournamentNetworkModeChange);
  window.removeEventListener("online", onTournamentNetworkModeChange);
  window.removeEventListener("offline", onTournamentNetworkModeChange);
  if (sharedTournamentChannel !== null) {
    sharedTournamentChannel.close();
    sharedTournamentChannel = null;
  }
}

export function useTournamentStore(): {
  state: UnifiedTournamentState;
  summary: DerivedTournamentSummary;
  hydrated: boolean;
  syncMode: "supabase" | "local";
  syncRevision: number;
} {
  const [state, setState] = useState<UnifiedTournamentState>(() =>
    createDefaultUnifiedTournamentState(),
  );
  const [hydrated, setHydrated] = useState<boolean>(false);
  const [syncMode, setSyncMode] = useState<"supabase" | "local">("local");
  const [syncRevision, setSyncRevision] = useState<number>(0);

  useEffect(() => {
    const applyShared = () => {
      setState(sharedTournamentState);
      setSyncMode(sharedSyncMode);
      setSyncRevision(sharedSyncRevision);
    };

    tournamentSubscribers.add(applyShared);
    retainTournamentCoordinator();
    applyShared();
    setHydrated(true);

    return () => {
      tournamentSubscribers.delete(applyShared);
      releaseTournamentCoordinator();
    };
  }, []);

  const summary = useMemo(() => deriveTournamentViews(state), [state]);

  return { state, summary, hydrated, syncMode, syncRevision };
}
