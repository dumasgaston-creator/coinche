// Registre et prechargeur des clips video Higgsfield pour /live et le recap mobile

export type MomentClipId =
  | "verdict"
  | "repechage"
  | "demies"
  | "finale"
  | "ambient-loop"
  | "story-champions";

export interface MomentClipConfig {
  id: MomentClipId;
  label: string;
  aspectRatio: "16:9" | "9:16";
  maxSizeKb: number;
  webmSrc: string;
  mp4Src: string;
  posterSrc: string;
  fallbackColor: string;
  defaultLoop: boolean;
  preloadOnLive: boolean;
  // Passer a true des que les fichiers .webm/.mp4/-poster.jpg sont dans public/live/clips/
  available: boolean;
}

export const MOMENT_CLIPS: Record<MomentClipId, MomentClipConfig> = {
  verdict: {
    id: "verdict",
    label: "Verdict des poules",
    aspectRatio: "16:9",
    maxSizeKb: 3072,
    webmSrc: "/live/clips/verdict.webm",
    mp4Src: "/live/clips/verdict.mp4",
    posterSrc: "/live/clips/verdict-poster.jpg",
    fallbackColor: "#161210",
    defaultLoop: false,
    preloadOnLive: true,
    available: false,
  },
  repechage: {
    id: "repechage",
    label: "Repêchage",
    aspectRatio: "16:9",
    maxSizeKb: 3072,
    webmSrc: "/live/clips/repechage.webm",
    mp4Src: "/live/clips/repechage.mp4",
    posterSrc: "/live/clips/repechage-poster.jpg",
    fallbackColor: "#161210",
    defaultLoop: true,
    preloadOnLive: true,
    available: false,
  },
  demies: {
    id: "demies",
    label: "Demi-finales",
    aspectRatio: "16:9",
    maxSizeKb: 3072,
    webmSrc: "/live/clips/demies.webm",
    mp4Src: "/live/clips/demies.mp4",
    posterSrc: "/live/clips/demies-poster.jpg",
    fallbackColor: "#161210",
    defaultLoop: false,
    preloadOnLive: true,
    available: false,
  },
  finale: {
    id: "finale",
    label: "Finale",
    aspectRatio: "16:9",
    maxSizeKb: 3072,
    webmSrc: "/live/clips/finale.webm",
    mp4Src: "/live/clips/finale.mp4",
    posterSrc: "/live/clips/finale-poster.jpg",
    fallbackColor: "#161210",
    defaultLoop: true,
    preloadOnLive: true,
    available: false,
  },
  "ambient-loop": {
    id: "ambient-loop",
    label: "Boucle de fond",
    aspectRatio: "16:9",
    maxSizeKb: 3072,
    webmSrc: "/live/clips/ambient-loop.webm",
    mp4Src: "/live/clips/ambient-loop.mp4",
    posterSrc: "/live/clips/ambient-loop-poster.jpg",
    fallbackColor: "#161210",
    defaultLoop: true,
    preloadOnLive: true,
    available: false,
  },
  "story-champions": {
    id: "story-champions",
    label: "Story Champions (mobile)",
    aspectRatio: "9:16",
    maxSizeKb: 1536,
    webmSrc: "/live/clips/story-champions.webm",
    mp4Src: "/live/clips/story-champions.mp4",
    posterSrc: "/live/clips/story-champions-poster.jpg",
    fallbackColor: "#161210",
    defaultLoop: false,
    preloadOnLive: false,
    available: true,
  },
};

export function getMomentClipConfig(clipId: MomentClipId): MomentClipConfig {
  return MOMENT_CLIPS[clipId];
}

export function getLivePreloadClips(): MomentClipConfig[] {
  return Object.values(MOMENT_CLIPS).filter(
    (clip) => clip.preloadOnLive && clip.available,
  );
}

// Choisit le format supporte pr eviter de precharger les deux fichiers
export function pickPreferredVideoSource(clip: MomentClipConfig): {
  href: string;
  type: "video/webm" | "video/mp4";
} {
  if (typeof document !== "undefined") {
    const probe = document.createElement("video");
    if (probe.canPlayType('video/webm; codecs="vp9"') !== "") {
      return { href: clip.webmSrc, type: "video/webm" };
    }
  }
  return { href: clip.mp4Src, type: "video/mp4" };
}

// Precharge les clips /live disponibles des le montage sans bloquer le rendu
export function preloadLiveMomentClips(): () => void {
  if (typeof document === "undefined") {
    return () => undefined;
  }

  const clips = getLivePreloadClips();
  if (clips.length === 0) {
    return () => undefined;
  }

  const createdLinks: HTMLLinkElement[] = [];

  for (const clip of clips) {
    const posterSelector = `link[data-moment-poster="${clip.id}"]`;
    if (document.head.querySelector(posterSelector) === null) {
      const posterLink = document.createElement("link");
      posterLink.rel = "preload";
      posterLink.as = "image";
      posterLink.href = clip.posterSrc;
      posterLink.setAttribute("data-moment-poster", clip.id);
      document.head.appendChild(posterLink);
      createdLinks.push(posterLink);
    }

    const videoSelector = `link[data-moment-video="${clip.id}"]`;
    if (document.head.querySelector(videoSelector) === null) {
      const preferred = pickPreferredVideoSource(clip);
      const videoLink = document.createElement("link");
      videoLink.rel = "preload";
      videoLink.as = "video";
      videoLink.href = preferred.href;
      videoLink.type = preferred.type;
      videoLink.setAttribute("data-moment-video", clip.id);
      document.head.appendChild(videoLink);
      createdLinks.push(videoLink);
    }
  }

  return () => {
    for (const link of createdLinks) {
      link.remove();
    }
  };
}
