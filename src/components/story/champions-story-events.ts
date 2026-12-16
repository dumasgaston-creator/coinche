// Pilotage unique d'ouverture de la Story Champions :
// - Auto-ouverture 1 seule fois (localStorage)
// - Ensuite, uniquement au clic sur "Coinch'Eirb" dans le header (ou bouton dedie)

export const CHAMPIONS_STORY_SEEN_KEY = "coincheirb-champions-story-seen-v1";
export const CHAMPIONS_STORY_OPEN_EVENT = "coincheirb-open-champions-story";

export function hasSeenChampionsStory(photoUrl: string): boolean {
  if (typeof window === "undefined") {
    return true;
  }
  try {
    const saved = window.localStorage.getItem(CHAMPIONS_STORY_SEEN_KEY);
    return saved === photoUrl;
  } catch {
    return false;
  }
}

export function markChampionsStorySeen(photoUrl: string): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.setItem(CHAMPIONS_STORY_SEEN_KEY, photoUrl);
  } catch {
    // ignore mode prive
  }
}

export function dispatchOpenChampionsStory(): void {
  if (typeof window === "undefined") {
    return;
  }
  window.dispatchEvent(new Event(CHAMPIONS_STORY_OPEN_EVENT));
}
