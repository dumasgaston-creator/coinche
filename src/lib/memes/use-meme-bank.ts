"use client";

import { useEffect, useState } from "react";
import {
  MEME_BANK_CHANNEL,
  MEME_BANK_LOCAL_EVENT,
  MEME_BANK_STORAGE_KEY,
  createDefaultMemeBankState,
  readMemeBankState,
  type CommunityMemeItem,
  type MemeBankState,
} from "@/lib/memes/meme-bank";

export function useMemeBankStore(): {
  bank: MemeBankState;
  hydrated: boolean;
} {
  const [bank, setBank] = useState<MemeBankState>(() =>
    createDefaultMemeBankState(),
  );
  const [hydrated, setHydrated] = useState<boolean>(false);

  useEffect(() => {
    setBank(readMemeBankState());
    setHydrated(true);

    function syncMemesFromServer() {
      void fetch("/api/casual/sync", { method: "GET", cache: "no-store" })
        .then(async (res) => {
          if (!res.ok) {
            return;
          }
          const payload = (await res.json().catch(() => null)) as {
            communityMemes?: CommunityMemeItem[];
          } | null;
          if (payload === null || !Array.isArray(payload.communityMemes)) {
            return;
          }

          const current = readMemeBankState();
          const builtins = current.items.filter((m) => m.isBuiltin);
          const remoteCommunity = payload.communityMemes.filter(
            (m) => m && typeof m.id === "string" && !m.isBuiltin,
          );
          const mergedItems = [...remoteCommunity, ...builtins];
          const nextState: MemeBankState = {
            moderationRequired: current.moderationRequired,
            items: mergedItems,
          };
          try {
            window.localStorage.setItem(
              MEME_BANK_STORAGE_KEY,
              JSON.stringify(nextState),
            );
          } catch {
            // Ignore
          }
          setBank(nextState);
        })
        .catch(() => {});
    }

    syncMemesFromServer();

    const refresh = () => {
      setBank(readMemeBankState());
    };

    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === MEME_BANK_STORAGE_KEY) {
        refresh();
      }
    };

    window.addEventListener(MEME_BANK_LOCAL_EVENT, refresh);
    window.addEventListener("storage", onStorage);

    // 3 min -> les memes changent rarement, inutile de taper /api/casual/sync toutes les 8s
    const pollId = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        syncMemesFromServer();
      }
    }, 180000);

    let channel: BroadcastChannel | null = null;
    if ("BroadcastChannel" in window) {
      try {
        channel = new BroadcastChannel(MEME_BANK_CHANNEL);
        channel.onmessage = () => {
          refresh();
        };
      } catch {
        channel = null;
      }
    }

    return () => {
      window.clearInterval(pollId);
      window.removeEventListener(MEME_BANK_LOCAL_EVENT, refresh);
      window.removeEventListener("storage", onStorage);
      if (channel !== null) {
        channel.close();
      }
    };
  }, []);

  return { bank, hydrated };
}
