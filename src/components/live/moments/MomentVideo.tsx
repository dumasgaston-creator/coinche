"use client";

import { useEffect, useRef, useState } from "react";
import { prefersReducedMotion } from "@/components/live/gsap-plugins";
import {
  getMomentClipConfig,
  type MomentClipId,
} from "@/components/live/moments/moment-clips";

export interface MomentVideoProps {
  clipId: MomentClipId;
  loop?: boolean;
  opacity?: number;
  scrimOpacity?: number;
  preload?: "auto" | "metadata" | "none";
  className?: string;
  onReady?: () => void;
  onEnded?: () => void;
  onFallback?: () => void;
}

// Couche A : clip video Higgsfield en fond avec secours uni #161210 et respect reduced-motion
export function MomentVideo(props: MomentVideoProps) {
  const clip = getMomentClipConfig(props.clipId);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [isReady, setIsReady] = useState<boolean>(false);
  const [hasError, setHasError] = useState<boolean>(false);
  const [reducedMotion, setReducedMotion] = useState<boolean>(false);

  const shouldLoop = props.loop ?? clip.defaultLoop;
  const videoOpacity = props.opacity ?? 0.44;
  const scrimOpacity = props.scrimOpacity ?? 0.52;
  const preloadMode = props.preload ?? "auto";

  // Reset de l'etat si on change de clip
  useEffect(() => {
    setIsReady(false);
    setHasError(false);
  }, [props.clipId]);

  // Ecoute prefers-reduced-motion sans casser le SSR
  useEffect(() => {
    setReducedMotion(prefersReducedMotion());
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const handleChange = () => {
      setReducedMotion(mq.matches);
    };
    mq.addEventListener("change", handleChange);
    return () => {
      mq.removeEventListener("change", handleChange);
    };
  }, []);

  const canRenderVideo = clip.available && !hasError && !reducedMotion;
  const canRenderStaticPoster = clip.available && !hasError && reducedMotion;

  // Lance la lecture en silence et bascule proprement en secours si le navigateur bloque
  useEffect(() => {
    if (!canRenderVideo) {
      return;
    }
    const videoEl = videoRef.current;
    if (videoEl === null) {
      return;
    }
    videoEl.muted = true;
    const playAttempt = videoEl.play();
    if (playAttempt !== undefined) {
      playAttempt.catch(() => {
        setHasError(true);
        if (props.onFallback !== undefined) {
          props.onFallback();
        }
      });
    }
  }, [canRenderVideo, props.clipId, props.onFallback]);

  const handleVideoReady = () => {
    setIsReady(true);
    if (props.onReady !== undefined) {
      props.onReady();
    }
  };

  const handleVideoError = () => {
    setHasError(true);
    if (props.onFallback !== undefined) {
      props.onFallback();
    }
  };

  let containerClass = "moment-video-layer";
  if (props.className !== undefined && props.className.length > 0) {
    containerClass = `moment-video-layer ${props.className}`;
  }

  let computedVideoOpacity = 0;
  if (isReady) {
    computedVideoOpacity = videoOpacity;
  }

  let layerMode = "fallback";
  if (canRenderVideo) {
    layerMode = "video";
  } else if (canRenderStaticPoster) {
    layerMode = "poster";
  }

  return (
    <div
      className={containerClass}
      style={{ backgroundColor: clip.fallbackColor }}
      data-moment-video={clip.id}
      data-video-mode={layerMode}
      aria-hidden="true"
    >
      {canRenderVideo && (
        <video
          ref={videoRef}
          className="moment-video-media"
          style={{ opacity: computedVideoOpacity }}
          muted
          autoPlay
          playsInline
          loop={shouldLoop}
          preload={preloadMode}
          poster={clip.posterSrc}
          tabIndex={-1}
          onCanPlay={handleVideoReady}
          onLoadedData={handleVideoReady}
          onError={handleVideoError}
          onEnded={props.onEnded}
        >
          <source src={clip.webmSrc} type="video/webm" />
          <source
            src={clip.mp4Src}
            type="video/mp4"
            onError={handleVideoError}
          />
        </video>
      )}

      {canRenderStaticPoster && (
        <img
          src={clip.posterSrc}
          alt=""
          className="moment-video-media"
          style={{ opacity: videoOpacity }}
          onError={handleVideoError}
        />
      )}

      <div
        className="moment-video-scrim"
        style={{ opacity: scrimOpacity }}
      />
    </div>
  );
}
