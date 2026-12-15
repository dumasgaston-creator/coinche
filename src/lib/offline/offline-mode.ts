export const OFFLINE_MODE_STORAGE_KEY = "coincheirb-offline-mode-v1";
export const OFFLINE_MODE_EVENT = "coincheirb-offline-mode-changed";
export const OFFLINE_MODE_CHANNEL = "coincheirb-offline-mode-sync";

// Lit la pref mode hors-ligne / eco batterie
export function readOfflineModePreference(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  try {
    return window.localStorage.getItem(OFFLINE_MODE_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

// Active ou coupe le mode local sans serveur
export function writeOfflineModePreference(enabled: boolean): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    if (enabled) {
      window.localStorage.setItem(OFFLINE_MODE_STORAGE_KEY, "1");
    } else {
      window.localStorage.removeItem(OFFLINE_MODE_STORAGE_KEY);
    }
  } catch {
    // Ignore erreur quota
  }

  try {
    window.dispatchEvent(new CustomEvent(OFFLINE_MODE_EVENT));
  } catch {
    // Ignore
  }

  if ("BroadcastChannel" in window) {
    try {
      const ch = new BroadcastChannel(OFFLINE_MODE_CHANNEL);
      ch.postMessage({ kind: "offline_mode", enabled });
      ch.close();
    } catch {
      // Ignore
    }
  }
}

export function isBrowserOfflineNow(): boolean {
  if (typeof navigator === "undefined") {
    return false;
  }
  return navigator.onLine === false;
}

// Vrai si on ne doit lancer aucune requete serveur (mode local OU pas de reseau)
export function isNetworkSyncDisabled(): boolean {
  return readOfflineModePreference() || isBrowserOfflineNow();
}
