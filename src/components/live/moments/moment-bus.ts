"use client";

import { getOptionalBrowserSupabaseClient } from "@/components/live/live-data-source";
import type {
  DemoFinalVariant,
  DemoRepechageVariant,
  LiveMomentId,
  LiveMomentSource,
  LiveMomentTriggerMessage,
} from "@/components/live/moments/types";

export const MOMENT_BROADCAST_CHANNEL = "coincheirb-live-moments";
const MOMENT_STORAGE_KEY = "coincheirb-live-moment-trigger";
const MOMENT_DOM_EVENT = "coincheirb-live-moment";

function isValidMomentId(value: unknown): value is LiveMomentId {
  return (
    value === "M1_verdict" ||
    value === "M2_repechage" ||
    value === "M3_bracket_deal" ||
    value === "M3_repechage_route" ||
    value === "M3_match_advance" ||
    value === "M4_semifinals" ||
    value === "M5_final"
  );
}

function isValidSource(value: unknown): value is LiveMomentSource {
  return value === "auto" || value === "admin" || value === "demo";
}

function isValidDemoVariant(value: unknown): value is DemoRepechageVariant {
  return value === "4es" || value === "3es" || value === "tie";
}

function isValidDemoFinalVariant(value: unknown): value is DemoFinalVariant {
  return value === "intro" || value === "champion";
}

function parseTriggerMessage(raw: unknown): LiveMomentTriggerMessage | null {
  if (typeof raw !== "object" || raw === null) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  if (obj.type !== "coincheirb:trigger-moment") {
    return null;
  }
  if (!isValidMomentId(obj.momentId)) {
    return null;
  }

  let source: LiveMomentSource = "admin";
  if (isValidSource(obj.source)) {
    source = obj.source;
  }

  let forceReplay = true;
  if (typeof obj.forceReplay === "boolean") {
    forceReplay = obj.forceReplay;
  }

  let sentAt = new Date().toISOString();
  if (typeof obj.sentAt === "string" && obj.sentAt.length > 0) {
    sentAt = obj.sentAt;
  }

  const parsed: LiveMomentTriggerMessage = {
    type: "coincheirb:trigger-moment",
    momentId: obj.momentId,
    source,
    forceReplay,
    sentAt,
  };

  if (isValidDemoVariant(obj.demoVariant)) {
    parsed.demoVariant = obj.demoVariant;
  }
  if (isValidDemoFinalVariant(obj.demoFinalVariant)) {
    parsed.demoFinalVariant = obj.demoFinalVariant;
  }

  return parsed;
}

// Envoie un ordre de declenchement (admin ou demo) vers /live
export function publishLiveMomentTrigger(params: {
  momentId: LiveMomentId;
  source?: LiveMomentSource;
  forceReplay?: boolean;
  demoVariant?: DemoRepechageVariant;
  demoFinalVariant?: DemoFinalVariant;
}): void {
  if (typeof window === "undefined") {
    return;
  }

  const payload: LiveMomentTriggerMessage = {
    type: "coincheirb:trigger-moment",
    momentId: params.momentId,
    source: params.source ?? "admin",
    forceReplay: params.forceReplay ?? true,
    sentAt: new Date().toISOString(),
  };
  if (params.demoVariant !== undefined) {
    payload.demoVariant = params.demoVariant;
  }
  if (params.demoFinalVariant !== undefined) {
    payload.demoFinalVariant = params.demoFinalVariant;
  }

  // 1. Meme onglet
  window.dispatchEvent(new CustomEvent(MOMENT_DOM_EVENT, { detail: payload }));

  // 2. Cross-tab via BroadcastChannel
  if (typeof BroadcastChannel !== "undefined") {
    try {
      const channel = new BroadcastChannel(MOMENT_BROADCAST_CHANNEL);
      channel.postMessage(payload);
      channel.close();
    } catch {
      // Ignore si bloque
    }
  }

  // 3. Fallback localStorage
  try {
    window.localStorage.setItem(MOMENT_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore si quota plein
  }
}

// Ecoute les declenchements manuels admin / demo sur /live
export function subscribeLiveMomentTriggers(
  onTrigger: (msg: LiveMomentTriggerMessage) => void,
): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }

  const cleanups: Array<() => void> = [];

  const handleDomEvent = (event: Event) => {
    const custom = event as CustomEvent<unknown>;
    const parsed = parseTriggerMessage(custom.detail);
    if (parsed !== null) {
      onTrigger(parsed);
    }
  };
  window.addEventListener(MOMENT_DOM_EVENT, handleDomEvent);
  cleanups.push(() => {
    window.removeEventListener(MOMENT_DOM_EVENT, handleDomEvent);
  });

  if (typeof BroadcastChannel !== "undefined") {
    try {
      const channel = new BroadcastChannel(MOMENT_BROADCAST_CHANNEL);
      channel.onmessage = (event: MessageEvent<unknown>) => {
        const parsed = parseTriggerMessage(event.data);
        if (parsed !== null) {
          onTrigger(parsed);
        }
      };
      cleanups.push(() => {
        channel.close();
      });
    } catch {
      // Ignore
    }
  }

  const handleStorage = (event: StorageEvent) => {
    if (event.key !== MOMENT_STORAGE_KEY || event.newValue === null) {
      return;
    }
    try {
      const raw: unknown = JSON.parse(event.newValue);
      const parsed = parseTriggerMessage(raw);
      if (parsed !== null) {
        onTrigger(parsed);
      }
    } catch {
      // Ignore JSON invalide
    }
  };
  window.addEventListener("storage", handleStorage);
  cleanups.push(() => {
    window.removeEventListener("storage", handleStorage);
  });

  // 4. Supabase Realtime broadcast (pilotage multi-appareils /admin -> /live)
  const supabase = getOptionalBrowserSupabaseClient();
  if (supabase !== null) {
    try {
      const rtChannel = supabase
        .channel(MOMENT_BROADCAST_CHANNEL)
        .on("broadcast", { event: "trigger_moment" }, (evt) => {
          const parsed = parseTriggerMessage(evt.payload);
          if (parsed !== null) {
            onTrigger(parsed);
          }
        })
        .subscribe();

      cleanups.push(() => {
        void supabase.removeChannel(rtChannel);
      });
    } catch {
      // Ignore si realtime indisponible
    }
  }

  return () => {
    for (const cleanup of cleanups) {
      cleanup();
    }
  };
}
