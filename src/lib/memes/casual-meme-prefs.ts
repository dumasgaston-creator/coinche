"use client";

const CASUAL_MEMES_ENABLED_KEY = "coincheirb-casual-memes-enabled-v1";
export const CASUAL_MEMES_PREF_EVENT = "coincheirb-casual-memes-pref-updated";

/**
 * Preference utilisateur pour les pop-ups de memes en mode Partie Libre (/jouer).
 * Strictement separe du mode Tournoi (ou les memes restent uniquement sur l'ecran geant /live).
 */
export function readCasualMemesEnabled(): boolean {
  if (typeof window === "undefined") {
    return true;
  }
  try {
    const raw = window.localStorage.getItem(CASUAL_MEMES_ENABLED_KEY);
    if (raw === null) {
      return true;
    }
    return raw !== "false";
  } catch {
    return true;
  }
}

export function writeCasualMemesEnabled(enabled: boolean): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.setItem(CASUAL_MEMES_ENABLED_KEY, String(enabled));
    window.dispatchEvent(new CustomEvent(CASUAL_MEMES_PREF_EVENT));
  } catch {
    // Ignore
  }
}
