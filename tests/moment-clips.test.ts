import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  getLivePreloadClips,
  getMomentClipConfig,
  MOMENT_CLIPS,
  pickPreferredVideoSource,
  preloadLiveMomentClips,
  type MomentClipId,
} from "../src/components/live/moments/moment-clips.ts";

describe("moment-clips — registre et prechargement", () => {
  const expectedIds: MomentClipId[] = [
    "verdict",
    "repechage",
    "demies",
    "finale",
    "ambient-loop",
    "story-champions",
  ];

  it("declare les 6 clips avec chemins WebM, MP4 et poster valides", () => {
    for (const id of expectedIds) {
      const clip = getMomentClipConfig(id);
      assert.equal(clip.id, id);
      assert.equal(clip.webmSrc, `/live/clips/${id}.webm`);
      assert.equal(clip.mp4Src, `/live/clips/${id}.mp4`);
      assert.equal(clip.posterSrc, `/live/clips/${id}-poster.jpg`);
      assert.equal(clip.fallbackColor, "#161210");
    }
  });

  it("respecte les ratios et budgets de poids (16:9 <= 3 Mo, 9:16 <= 1,5 Mo)", () => {
    for (const clip of Object.values(MOMENT_CLIPS)) {
      if (clip.id === "story-champions") {
        assert.equal(clip.aspectRatio, "9:16");
        assert.ok(clip.maxSizeKb <= 1536);
        assert.equal(clip.preloadOnLive, false);
      } else {
        assert.equal(clip.aspectRatio, "16:9");
        assert.ok(clip.maxSizeKb <= 3072);
        assert.equal(clip.preloadOnLive, true);
      }
    }
  });

  it("ne precharge pas les clips tant qu'ils ne sont pas disponibles sur disque", () => {
    const preloaded = getLivePreloadClips();
    for (const clip of preloaded) {
      assert.equal(clip.available, true);
      assert.equal(clip.preloadOnLive, true);
    }
  });

  it("choisit une source valide en environnement Node (SSR) sans planter", () => {
    const clip = getMomentClipConfig("repechage");
    const preferred = pickPreferredVideoSource(clip);
    assert.equal(preferred.href, "/live/clips/repechage.mp4");
    assert.equal(preferred.type, "video/mp4");

    const cleanup = preloadLiveMomentClips();
    assert.equal(typeof cleanup, "function");
    cleanup();
  });
});
