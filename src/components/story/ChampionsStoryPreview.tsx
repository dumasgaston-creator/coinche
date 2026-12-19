"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import gsap from "gsap";
import { prefersReducedMotion } from "@/components/live/gsap-plugins";
import { ArrowRightIcon, XIcon } from "@/components/icons/Icons";
import "./champions-story.css";

type BackdropMode = "higgsfield" | "gsap";

interface DemoStoryData {
  storyLabel: string;
  players: [string, string];
  opponentName: string;
  scoreWinner: number;
  scoreLoser: number;
  photoUrl: string;
}

const LAST_WINNERS: DemoStoryData = {
  storyLabel: "Vainqueurs Santa Coinche · Coinch'Eirb",
  players: ["Lilian", "Marion"],
  opponentName: "Finale Santa Coinche",
  scoreWinner: 1000,
  scoreLoser: 890,
  photoUrl: "/assets/vainqueurs/vainqueur-santa-coinche.jpg",
};

// Disque sombre de la video mesure sur la frame finale : 720x779 sur 720x1280
const PHOTO_DISC_WIDTH_PERCENT = "98%";
const PHOTO_DISC_HEIGHT_PERCENT = "62%";
// L'anneau d'or se pose vers 2.8 s dans le clip Higgsfield
const VIDEO_PORTRAIT_DELAY = 2.8;
const GSAP_PORTRAIT_DELAY = 0.45;

export interface ChampionsStoryPreviewProps {
  // Mode pop-up (accueil) : plein ecran, juste une croix pr fermer
  modal?: boolean;
  onClose?: () => void;
  photoUrl?: string;
  teamLabel?: string;
  storyLabel?: string;
  headline?: string;
  opponentName?: string;
  scoreWinner?: number;
  scoreLoser?: number;
}

// Story Champions mobile : clip Higgsfield 9:16 + photo des vainqueurs animee en GSAP
export function ChampionsStoryPreview(props: ChampionsStoryPreviewProps) {
  const isModal = props.modal === true;
  const activePhotoUrl = props.photoUrl ?? LAST_WINNERS.photoUrl;
  const activeTeamLabel =
    props.teamLabel ?? `${LAST_WINNERS.players[0]} & ${LAST_WINNERS.players[1]}`;
  const activeStoryLabel = props.storyLabel ?? LAST_WINNERS.storyLabel;
  const activeHeadline = props.headline ?? "Champions";
  const activeOpponentName = props.opponentName ?? LAST_WINNERS.opponentName;
  const activeScoreWinner = props.scoreWinner ?? LAST_WINNERS.scoreWinner;
  const activeScoreLoser = props.scoreLoser ?? LAST_WINNERS.scoreLoser;

  const [mode, setMode] = useState<BackdropMode>("higgsfield");
  const [runKey, setRunKey] = useState<number>(0);
  const [displayScore, setDisplayScore] = useState<number>(0);
  const [videoFailed, setVideoFailed] = useState<boolean>(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const timelineRef = useRef<gsap.core.Timeline | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const badgeRef = useRef<HTMLDivElement | null>(null);
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const portraitRef = useRef<HTMLDivElement | null>(null);
  const scoreCardRef = useRef<HTMLDivElement | null>(null);
  const footerRef = useRef<HTMLAnchorElement | null>(null);
  const gsapRingRef = useRef<HTMLDivElement | null>(null);
  const gsapRaysRef = useRef<HTMLDivElement | null>(null);

  const restartVideoFromStart = useCallback(() => {
    const videoEl = videoRef.current;
    if (videoEl === null) {
      return;
    }
    videoEl.pause();
    try {
      videoEl.currentTime = 0;
    } catch {
      // metadonnees pas encore la, la lecture repartira de 0 de tte facon
    }
    videoEl.muted = true;
    const playPromise = videoEl.play();
    if (playPromise !== undefined) {
      playPromise.catch(() => {
        setVideoFailed(true);
      });
    }
  }, []);

  const replay = useCallback(() => {
    setVideoFailed(false);
    setDisplayScore(0);
    if (mode === "higgsfield") {
      restartVideoFromStart();
    }
    setRunKey((prev) => prev + 1);
  }, [mode, restartVideoFromStart]);

  const toggleMode = useCallback(() => {
    setVideoFailed(false);
    setDisplayScore(0);
    setMode((prev) => {
      if (prev === "higgsfield") {
        return "gsap";
      }
      return "higgsfield";
    });
    setRunKey((prev) => prev + 1);
  }, []);

  // Echap + scroll bloque derriere le pop-up
  useEffect(() => {
    if (!isModal) {
      return;
    }
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && props.onClose !== undefined) {
        props.onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isModal, props.onClose]);

  useEffect(() => {
    const reduced = prefersReducedMotion();
    const scoreState = { value: 0 };

    if (mode === "higgsfield" && !reduced) {
      restartVideoFromStart();
    }

    if (reduced) {
      setDisplayScore(activeScoreWinner);
      return;
    }

    setDisplayScore(0);

    let portraitDelay = GSAP_PORTRAIT_DELAY;
    if (mode === "higgsfield") {
      portraitDelay = VIDEO_PORTRAIT_DELAY;
    }

    // sinon 2 timelines se battent au replay
    if (timelineRef.current !== null) {
      timelineRef.current.kill();
      timelineRef.current = null;
    }

    const ctx = gsap.context(() => {
      const tl = gsap.timeline();
      timelineRef.current = tl;

      if (progressBarRef.current !== null) {
        gsap.set(progressBarRef.current, { scaleX: 0, transformOrigin: "left center" });
        tl.to(progressBarRef.current, { scaleX: 1, duration: 5.5, ease: "none" }, 0);
      }

      if (mode === "gsap") {
        if (gsapRaysRef.current !== null) {
          tl.fromTo(
            gsapRaysRef.current,
            { rotate: -18, opacity: 0 },
            { rotate: 18, opacity: 0.55, duration: 5.5, ease: "power1.out" },
            0,
          );
        }
        if (gsapRingRef.current !== null) {
          tl.fromTo(
            gsapRingRef.current,
            { xPercent: -50, yPercent: -50, scale: 0.72, opacity: 0 },
            { xPercent: -50, yPercent: -50, scale: 1, opacity: 1, duration: 0.85, ease: "expo.out" },
            0.25,
          );
        }
      }

      if (badgeRef.current !== null) {
        gsap.set(badgeRef.current, { y: -14, opacity: 0 });
        tl.to(badgeRef.current, { y: 0, opacity: 1, duration: 0.45, ease: "power3.out" }, 0.2);
      }

      if (titleRef.current !== null) {
        gsap.set(titleRef.current, { y: 24, opacity: 0, letterSpacing: "0.18em" });
        tl.to(
          titleRef.current,
          { y: 0, opacity: 1, letterSpacing: "0.06em", duration: 0.65, ease: "expo.out" },
          0.35,
        );
      }

      // photo calee dans le repere 9:16 commun avec la video
      if (portraitRef.current !== null) {
        gsap.set(portraitRef.current, {
          xPercent: -50,
          yPercent: -50,
          scale: 0.42,
          opacity: 0,
          rotate: -4,
        });
        tl.to(
          portraitRef.current,
          {
            xPercent: -50,
            yPercent: -50,
            scale: 1,
            opacity: 1,
            rotate: 0,
            duration: 0.78,
            ease: "back.out(1.3)",
          },
          portraitDelay,
        );
      }

      if (scoreCardRef.current !== null) {
        gsap.set(scoreCardRef.current, { y: 28, opacity: 0 });
        tl.to(
          scoreCardRef.current,
          { y: 0, opacity: 1, duration: 0.55, ease: "power3.out" },
          portraitDelay + 0.35,
        );
        tl.to(
          scoreState,
          {
            value: activeScoreWinner,
            duration: 0.9,
            ease: "power2.out",
            onUpdate: () => {
              setDisplayScore(Math.round(scoreState.value));
            },
          },
          portraitDelay + 0.45,
        );
      }

      if (footerRef.current !== null) {
        gsap.set(footerRef.current, { y: 18, opacity: 0 });
        tl.to(
          footerRef.current,
          { y: 0, opacity: 1, duration: 0.45, ease: "power2.out" },
          portraitDelay + 0.85,
        );
      }
    }, stageRef);

    return () => {
      if (timelineRef.current !== null) {
        timelineRef.current.kill();
        timelineRef.current = null;
      }
      ctx.revert();
    };
  }, [mode, runKey, activeScoreWinner, restartVideoFromStart]);

  let modeLabel = "Fond : vidéo Higgsfield";
  let switchButtonLabel = "Fond GSAP pur";
  if (mode === "gsap") {
    modeLabel = "Fond : GSAP pur";
    switchButtonLabel = "Fond vidéo";
  }

  let showVideo = false;
  if (mode === "higgsfield" && !videoFailed) {
    showVideo = true;
  }

  // pop-up : vrai plein ecran facon story Insta
  let wrapperStyle: React.CSSProperties = {
    width: "100%",
    minHeight: "calc(100dvh - 132px)",
    backgroundColor: "#161210",
    color: "#FFFDF8",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    padding: "12px 12px 18px",
    gap: "10px",
    fontFamily: "'Plus Jakarta Sans', sans-serif",
  };
  let stageStyle: React.CSSProperties = {
    position: "relative",
    width: "min(100%, 375px)",
    height: "min(667px, calc(100dvh - 210px))",
    minHeight: "460px",
    borderRadius: "18px",
    overflow: "hidden",
    backgroundColor: "#161210",
    display: "flex",
    flexDirection: "column",
    justifyContent: "space-between",
    padding: "14px 16px 16px",
  };
  if (isModal) {
    wrapperStyle = {
      position: "fixed",
      inset: 0,
      zIndex: 200,
      width: "100vw",
      height: "100dvh",
      backgroundColor: "#161210",
      color: "#FFFDF8",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      overflow: "hidden",
      fontFamily: "'Plus Jakarta Sans', sans-serif",
    };
    stageStyle = {
      position: "relative",
      height: "100%",
      width: "100%",
      maxWidth: "min(100vw, calc(100dvh * 9 / 16))",
      overflow: "hidden",
      backgroundColor: "#161210",
      display: "flex",
      flexDirection: "column",
      justifyContent: "space-between",
      padding:
        "calc(env(safe-area-inset-top, 0px) + 12px) 16px calc(env(safe-area-inset-bottom, 0px) + 18px)",
    };
  }

  let ariaModal: true | undefined = undefined;
  if (isModal) {
    ariaModal = true;
  }

  return (
    <div style={wrapperStyle} aria-modal={ariaModal}>
      {/* Controles de test, seulement sur /story-test */}
      {!isModal && (
        <div
          style={{
            width: "min(100%, 375px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "8px",
            flexWrap: "wrap",
          }}
        >
          <span
            style={{
              fontSize: "11px",
              fontWeight: 700,
              color: "#E8A628",
              letterSpacing: "0.04em",
              textTransform: "uppercase",
            }}
          >
            {modeLabel}
          </span>
          <div style={{ display: "flex", gap: "6px" }}>
            <button
              type="button"
              onClick={replay}
              className="btn-story-test btn-story-test-primary"
            >
              Rejouer
            </button>
            <button type="button" onClick={toggleMode} className="btn-story-test">
              {switchButtonLabel}
            </button>
          </div>
        </div>
      )}

      <div
        ref={stageRef}
        className="cs-stage"
        style={stageStyle}
        role="dialog"
        aria-label={`Story ${activeStoryLabel}`}
      >
        {/* Calque arriere : video ou fond GSAP, repere 9:16 */}
        <div className="cs-cover-layer cs-video-layer">
          {showVideo && (
            <video
              ref={videoRef}
              muted
              autoPlay
              playsInline
              preload="auto"
              poster="/live/clips/story-champions-poster.jpg"
              onError={() => {
                setVideoFailed(true);
              }}
              style={{ width: "100%", height: "100%", display: "block", objectFit: "cover" }}
            >
              <source src="/live/clips/story-champions.webm" type="video/webm" />
              <source src="/live/clips/story-champions.mp4" type="video/mp4" />
            </video>
          )}

          {mode === "gsap" && (
            <div
              aria-hidden="true"
              style={{
                position: "absolute",
                inset: 0,
                background:
                  "radial-gradient(circle at 50% 50%, rgba(166, 70, 34, 0.45) 0%, #161210 72%)",
                overflow: "hidden",
              }}
            >
              <div
                ref={gsapRaysRef}
                style={{
                  position: "absolute",
                  inset: "-40%",
                  background:
                    "conic-gradient(from 0deg at 50% 50%, transparent 0deg, rgba(232, 166, 40, 0.16) 24deg, transparent 52deg, rgba(166, 70, 34, 0.18) 140deg, transparent 180deg, rgba(232, 166, 40, 0.14) 260deg, transparent 320deg)",
                }}
              />
              <div
                ref={gsapRingRef}
                style={{
                  position: "absolute",
                  top: "50%",
                  left: "50%",
                  height: `calc(${PHOTO_DISC_HEIGHT_PERCENT} + 14px)`,
                  aspectRatio: "1 / 1",
                  borderRadius: "999px",
                  border: "3px solid rgba(232, 166, 40, 0.9)",
                }}
              />
            </div>
          )}
        </div>

        {/* Voile pr garder la typo lisible en haut et en bas */}
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            inset: 0,
            zIndex: 1,
            background:
              "linear-gradient(180deg, rgba(22,18,16,0.72) 0%, rgba(22,18,16,0) 26%, rgba(22,18,16,0) 72%, rgba(22,18,16,0.9) 100%)",
            pointerEvents: "none",
          }}
        />

        {/* Calque photo : meme repere que la video, remplit 100 % du disque sombre */}
        <div className="cs-cover-layer" style={{ zIndex: 2 }}>
          <div
            ref={portraitRef}
            style={{
              position: "absolute",
              top: "50%",
              left: "50%",
              width: PHOTO_DISC_WIDTH_PERCENT,
              height: PHOTO_DISC_HEIGHT_PERCENT,
              borderRadius: "50%",
              overflow: "hidden",
              backgroundColor: "#221B17",
              boxShadow: "inset 0 0 18px rgba(22, 18, 16, 0.55)",
            }}
          >
            <img
              src={activePhotoUrl}
              alt={`Photo des derniers vainqueurs ${activeTeamLabel}`}
              style={{
                width: "100%",
                height: "100%",
                objectFit: "cover",
                objectPosition: "center 30%",
                display: "block",
              }}
            />
          </div>
        </div>

        {/* Haut : barre de progression + label + croix */}
        <div style={{ position: "relative", zIndex: 3 }}>
          <div
            style={{
              height: "3px",
              borderRadius: "999px",
              backgroundColor: "rgba(255, 253, 248, 0.25)",
              overflow: "hidden",
              marginBottom: "12px",
            }}
          >
            <div
              ref={progressBarRef}
              style={{ width: "100%", height: "100%", backgroundColor: "#E8A628" }}
            />
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "10px",
            }}
          >
            <div
              ref={badgeRef}
              style={{
                display: "inline-flex",
                alignItems: "center",
                minWidth: 0,
                padding: "5px 10px",
                borderRadius: "999px",
                backgroundColor: "rgba(22, 18, 16, 0.72)",
                border: "1px solid rgba(232, 166, 40, 0.5)",
                fontSize: "11px",
                fontWeight: 700,
                letterSpacing: "0.08em",
                textTransform: "uppercase",
                color: "#E8A628",
              }}
            >
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {activeStoryLabel}
              </span>
            </div>

            {isModal && props.onClose !== undefined && (
              <button
                type="button"
                className="cs-close-btn"
                onClick={props.onClose}
                aria-label="Fermer la story"
              >
                <XIcon size={18} />
              </button>
            )}
          </div>

          <h1
            ref={titleRef}
            style={{
              margin: "8px 0 0",
              fontFamily: "'Barlow Condensed', sans-serif",
              fontSize: "40px",
              lineHeight: 0.94,
              fontWeight: 800,
              textTransform: "uppercase",
              color: "#FFFDF8",
            }}
          >
            {activeHeadline}
          </h1>
        </div>

        {/* Bas : equipe, score final, lien vers le vrai classement */}
        <div
          style={{
            position: "relative",
            zIndex: 3,
            display: "flex",
            flexDirection: "column",
            gap: "8px",
          }}
        >
          <div
            ref={scoreCardRef}
            style={{
              backgroundColor: "rgba(22, 18, 16, 0.84)",
              border: "1px solid rgba(232, 166, 40, 0.4)",
              borderRadius: "14px",
              padding: "10px 12px",
            }}
          >
            <div
              style={{
                fontFamily: "'Barlow Condensed', sans-serif",
                fontSize: "26px",
                fontWeight: 800,
                lineHeight: 1.05,
                color: "#FFFDF8",
                textTransform: "uppercase",
              }}
            >
              {activeTeamLabel}
            </div>
            <div
              style={{
                marginTop: "4px",
                display: "flex",
                alignItems: "baseline",
                justifyContent: "space-between",
                gap: "8px",
              }}
            >
              <span style={{ fontSize: "12px", color: "rgba(255, 253, 248, 0.72)" }}>
                vs {activeOpponentName}
              </span>
              <span
                style={{
                  fontFamily: "'Barlow Condensed', sans-serif",
                  fontSize: "24px",
                  fontWeight: 800,
                  color: "#E8A628",
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {displayScore} – {activeScoreLoser}
              </span>
            </div>
          </div>

          <Link
            ref={footerRef}
            href="/classement"
            className="cs-ranking-link"
            onClick={props.onClose}
          >
            <span>Voir le classement général</span>
            <ArrowRightIcon size={16} />
          </Link>
        </div>
      </div>
    </div>
  );
}
