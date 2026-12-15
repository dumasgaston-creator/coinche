"use client";

import { useCallback, useEffect, useState } from "react";
import {
  OFFLINE_MODE_CHANNEL,
  OFFLINE_MODE_EVENT,
  OFFLINE_MODE_STORAGE_KEY,
  isBrowserOfflineNow,
  readOfflineModePreference,
  writeOfflineModePreference,
} from "@/lib/offline/offline-mode";

export function useOfflineMode(): {
  offlineMode: boolean;
  isBrowserOffline: boolean;
  effectiveOffline: boolean;
  setOfflineMode: (next: boolean) => void;
  toggleOfflineMode: () => void;
} {
  const [offlineMode, setOfflineModeState] = useState<boolean>(false);
  const [isBrowserOffline, setIsBrowserOffline] = useState<boolean>(false);

  useEffect(() => {
    setOfflineModeState(readOfflineModePreference());
    setIsBrowserOffline(isBrowserOfflineNow());

    const refresh = () => {
      setOfflineModeState(readOfflineModePreference());
      setIsBrowserOffline(isBrowserOfflineNow());
    };

    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === OFFLINE_MODE_STORAGE_KEY) {
        refresh();
      }
    };

    window.addEventListener(OFFLINE_MODE_EVENT, refresh);
    window.addEventListener("storage", onStorage);
    window.addEventListener("online", refresh);
    window.addEventListener("offline", refresh);

    let channel: BroadcastChannel | null = null;
    if ("BroadcastChannel" in window) {
      try {
        channel = new BroadcastChannel(OFFLINE_MODE_CHANNEL);
        channel.onmessage = () => {
          refresh();
        };
      } catch {
        channel = null;
      }
    }

    return () => {
      window.removeEventListener(OFFLINE_MODE_EVENT, refresh);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", refresh);
      if (channel !== null) {
        channel.close();
      }
    };
  }, []);

  const setOfflineMode = useCallback((next: boolean) => {
    writeOfflineModePreference(next);
    setOfflineModeState(next);
  }, []);

  const toggleOfflineMode = useCallback(() => {
    const next = !readOfflineModePreference();
    writeOfflineModePreference(next);
    setOfflineModeState(next);
  }, []);

  return {
    offlineMode,
    isBrowserOffline,
    effectiveOffline: offlineMode || isBrowserOffline,
    setOfflineMode,
    toggleOfflineMode,
  };
}
