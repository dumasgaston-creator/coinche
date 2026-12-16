"use client";

import { getOptionalBrowserSupabaseClient } from "@/components/live/live-data-source";
import type { TournamentFinishedSignal } from "@/lib/recap/types";

export const RECAP_SIGNAL_CHANNEL = "coincheirb-recap-signal";
const RECAP_OPEN_DOM_EVENT = "coincheirb:open-evening-recap";
const RECAP_STORAGE_KEY = "coincheirb-tournament-finished-signal";
const RECAP_SEEN_KEY = "coincheirb-recap-seen-id";

function parseFinishedSignal(raw: unknown): TournamentFinishedSignal | null {
  if (typeof raw !== "object" || raw === null) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  if (obj.type !== "coincheirb:tournament-finished") {
    return null;
  }
  if (typeof obj.tournamentId !== "string" || obj.tournamentId.length === 0) {
    return null;
  }
  let sentAt = new Date().toISOString();
  if (typeof obj.sentAt === "string" && obj.sentAt.length > 0) {
    sentAt = obj.sentAt;
  }
  return {
    type: "coincheirb:tournament-finished",
    tournamentId: obj.tournamentId,
    sentAt,
  };
}

// Ouvre manuellement le recap (ex. bouton "Revoir le recap" sur Classement)
export function requestOpenEveningRecap(params?: {
  tournamentId?: string;
  teamCode?: string | null;
}): void {
  if (typeof window === "undefined") {
    return;
  }
  window.dispatchEvent(
    new CustomEvent(RECAP_OPEN_DOM_EVENT, {
      detail: {
        tournamentId: params?.tournamentId ?? null,
        teamCode: params?.teamCode ?? null,
      },
    }),
  );
}

// Diffuse le signal leger "tournoi termine" vers les onglets ouverts (sans transporter le JSON)
export function broadcastTournamentFinishedLocal(tournamentId: string): void {
  if (typeof window === "undefined") {
    return;
  }
  const signal: TournamentFinishedSignal = {
    type: "coincheirb:tournament-finished",
    tournamentId,
    sentAt: new Date().toISOString(),
  };

  if (typeof BroadcastChannel !== "undefined") {
    try {
      const channel = new BroadcastChannel(RECAP_SIGNAL_CHANNEL);
      channel.postMessage(signal);
      channel.close();
    } catch {
      // Ignore
    }
  }

  try {
    window.localStorage.setItem(RECAP_STORAGE_KEY, JSON.stringify(signal));
  } catch {
    // Ignore
  }
}

export function markRecapSeen(tournamentId: string): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.setItem(RECAP_SEEN_KEY, tournamentId);
  } catch {
    // Ignore
  }
}

export function hasSeenRecap(tournamentId: string): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  try {
    return window.localStorage.getItem(RECAP_SEEN_KEY) === tournamentId;
  } catch {
    return false;
  }
}

// Ecoute le signal "tournoi termine" (Supabase Realtime + BroadcastChannel + storage) + ouverture manuelle
export function subscribeEveningRecapTriggers(handlers: {
  onTournamentFinished: (signal: TournamentFinishedSignal) => void;
  onManualOpen: (detail: { tournamentId: string | null; teamCode: string | null }) => void;
}): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }

  const cleanups: Array<() => void> = [];

  const onDomOpen = (event: Event) => {
    const custom = event as CustomEvent<{
      tournamentId?: string | null;
      teamCode?: string | null;
    }>;
    handlers.onManualOpen({
      tournamentId: custom.detail?.tournamentId ?? null,
      teamCode: custom.detail?.teamCode ?? null,
    });
  };
  window.addEventListener(RECAP_OPEN_DOM_EVENT, onDomOpen);
  cleanups.push(() => {
    window.removeEventListener(RECAP_OPEN_DOM_EVENT, onDomOpen);
  });

  if (typeof BroadcastChannel !== "undefined") {
    try {
      const channel = new BroadcastChannel(RECAP_SIGNAL_CHANNEL);
      channel.onmessage = (event: MessageEvent<unknown>) => {
        const parsed = parseFinishedSignal(event.data);
        if (parsed !== null) {
          handlers.onTournamentFinished(parsed);
        }
      };
      cleanups.push(() => {
        channel.close();
      });
    } catch {
      // Ignore
    }
  }

  const onStorage = (event: StorageEvent) => {
    if (event.key !== RECAP_STORAGE_KEY || event.newValue === null) {
      return;
    }
    try {
      const parsed = parseFinishedSignal(JSON.parse(event.newValue));
      if (parsed !== null) {
        handlers.onTournamentFinished(parsed);
      }
    } catch {
      // Ignore
    }
  };
  window.addEventListener("storage", onStorage);
  cleanups.push(() => {
    window.removeEventListener("storage", onStorage);
  });

  const supabase = getOptionalBrowserSupabaseClient();
  if (supabase !== null) {
    try {
      const rtChannel = supabase
        .channel(RECAP_SIGNAL_CHANNEL)
        .on("broadcast", { event: "tournament_finished" }, (evt) => {
          const parsed = parseFinishedSignal(evt.payload);
          if (parsed !== null) {
            handlers.onTournamentFinished(parsed);
          }
        })
        .subscribe();

      cleanups.push(() => {
        void supabase.removeChannel(rtChannel);
      });
    } catch {
      // Ignore
    }
  }

  return () => {
    for (const fn of cleanups) {
      fn();
    }
  };
}
