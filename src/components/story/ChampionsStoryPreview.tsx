"use client";

import { useCallback, useEffect, useRef, useState, type TouchEvent } from "react";
import Link from "next/link";
import gsap from "gsap";
import { prefersReducedMotion } from "@/components/live/gsap-plugins";
import { ArrowRightIcon, XIcon } from "@/components/icons/Icons";
import {
  WrappedBadgesSlide,
  WrappedBracketSlide,
  WrappedLeaderboardSlide,
} from "@/components/story/WrappedStorySlides";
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
  opponentName: "Childe / PA",
  scoreWinner: 0,
  scoreLoser: 0,
  photoUrl: "/assets/vainqueurs/vainqueur-santa-coinche.jpg",
};

const WRAPPED_SLIDE_LABELS: readonly string[] = [
  "Champions",
  "Arbre",
  "Top 5",
  "Badges",
];

const SLIDE_DURATIONS_SEC: readonly number[] = [5.8, 6.5, 6.5, 7.0];

// Disque sombre de la video mesure sur la frame finale : 720x779 sur 720x1280
const PHOTO_DISC_WIDTH_PERCENT = "98%";
const PHOTO_DISC_HEIGHT_PERCENT = "62%";
// L'anneau d'or se pose vers 2.8 s dans le clip Higgsfield
const VIDEO_PORTRAIT_DELAY = 2.8;
const GSAP_PORTRAIT_DELAY = 0.45;

export interface ChampionsStoryPreviewProps {
  // Mode pop-up (accueil) : plein ecran, juste une croix pr fermer
  modal?: boolean;
  // Story perso fin de partie : 1 seule slide, sans Wrapped multi-slides
  singleSlide?: boolean;
  onClose?: () => void;
  photoUrl?: string;
  teamLabel?: string;
  storyLabel?: string;
  headline?: string;
  opponentName?: string;
  scoreWinner?: number;
  scoreLoser?: number;
}

// Story Champions & Santa Coinche Wrapped : 4 slides interactives (video 9:16 + arbre + Top 5 Elo + badges 3D)
export function ChampionsStoryPreview(props: ChampionsStoryPreviewProps) {
  const isModal = props.modal === true;
  const isSingleSlide = props.singleSlide === true;
  let totalSlides = 4;
  if (isSingleSlide) {
    totalSlides = 1;
  }

  const activePhotoUrl = props.photoUrl ?? LAST_WINNERS.photoUrl;
  const activeTeamLabel =
    props.teamLabel ?? `${LAST_WINNERS.players[0]} & ${LAST_WINNERS.players[1]}`;
  const activeStoryLabel = props.storyLabel ?? LAST_WINNERS.storyLabel;
  const activeHeadline = props.headline ?? "Champions";
  const activeOpponentName = props.opponentName ?? LAST_WINNERS.opponentName;
  const activeScoreWinner = props.scoreWinner ?? LAST_WINNERS.scoreWinner;
  const activeScoreLoser = props.scoreLoser ?? LAST_WINNERS.scoreLoser;

  const [mode, setMode] = useState<BackdropMode>("higgsfield");
  const [slideIndex, setSlideIndex] = useState<number>(0);
  const [runKey, setRunKey] = useState<number>(0);
  const [displayScore, setDisplayScore] = useState<number>(0);
  const [videoFailed, setVideoFailed] = useState<boolean>(false);

  // Permet de previsualiser directement une slide sur /story-test?slide=1..3
  useEffect(() => {
    if (isModal || isSingleSlide || typeof window === "undefined") {
      return;
    }
    const raw = new URLSearchParams(window.location.search).get("slide");
    if (raw !== null) {
      const parsed = Number.parseInt(raw, 10);
      if (Number.isFinite(parsed) && parsed >= 0 && parsed < totalSlides) {
        setSlideIndex(parsed);
      }
    }
  }, [isModal, isSingleSlide, totalSlides]);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const timelineRef = useRef<gsap.core.Timeline | null>(null);
  const progressBarRefs = useRef<(HTMLDivElement | null)[]>([]);
  const badgeRef = useRef<HTMLDivElement | null>(null);
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const portraitRef = useRef<HTMLDivElement | null>(null);
  const scoreCardRef = useRef<HTMLDivElement | null>(null);
  const footerRef = useRef<HTMLAnchorElement | null>(null);
  const gsapRingRef = useRef<HTMLDivElement | null>(null);
  const gsapRaysRef = useRef<HTMLDivElement | null>(null);
  const touchStartXRef = useRef<number | null>(null);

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

  const goToSlide = useCallback(
    (targetIdx: number) => {
      const clamped = Math.max(0, Math.min(totalSlides - 1, targetIdx));
      setSlideIndex(clamped);
      setRunKey((prev) => prev + 1);
    },
    [totalSlides],
  );

  const goNextSlide = useCallback(() => {
    if (slideIndex < totalSlides - 1) {
      goToSlide(slideIndex + 1);
      return;
    }
    // Fin du Wrapped : reboucle sur la 1re slide au tap
    if (!isSingleSlide) {
      goToSlide(0);
    }
  }, [slideIndex, totalSlides, isSingleSlide, goToSlide]);

  const goPrevSlide = useCallback(() => {
    if (slideIndex > 0) {
      goToSlide(slideIndex - 1);
      return;
    }
    setRunKey((prev) => prev + 1);
  }, [slideIndex, goToSlide]);

  const replay = useCallback(() => {
    setVideoFailed(false);
    setDisplayScore(0);
    if (slideIndex === 0 && mode === "higgsfield") {
      restartVideoFromStart();
    }
    setRunKey((prev) => prev + 1);
  }, [mode, slideIndex, restartVideoFromStart]);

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

  // Clavier : Echap + fleches gauche/droite pr naviguer les slides
  useEffect(() => {
    let previousOverflow = "";
    if (isModal) {
      previousOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && isModal && props.onClose !== undefined) {
        props.onClose();
      } else if (event.key === "ArrowRight" && !isSingleSlide) {
        goNextSlide();
      } else if (event.key === "ArrowLeft" && !isSingleSlide) {
        goPrevSlide();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      if (isModal) {
        document.body.style.overflow = previousOverflow;
      }
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isModal, isSingleSlide, props.onClose, goNextSlide, goPrevSlide]);

  // Animation de la barre de progression active + choregraphie Slide 0
  useEffect(() => {
    const reduced = prefersReducedMotion();
    const scoreState = { value: 0 };

    if (slideIndex === 0 && mode === "higgsfield" && !reduced) {
      restartVideoFromStart();
    }

    // Met a jour l'etat visuel instantane des barres passees / futures
    for (let i = 0; i < totalSlides; i += 1) {
      const bar = progressBarRefs.current[i];
      if (bar === null || bar === undefined) {
        continue;
      }
      if (i < slideIndex) {
        gsap.set(bar, { scaleX: 1, transformOrigin: "left center" });
      } else if (i > slideIndex) {
        gsap.set(bar, { scaleX: 0, transformOrigin: "left center" });
      } else if (reduced) {
        gsap.set(bar, { scaleX: 1, transformOrigin: "left center" });
      }
    }

    if (reduced) {
      setDisplayScore(activeScoreWinner);
      return;
    }

    if (slideIndex === 0) {
      setDisplayScore(0);
    }

    let portraitDelay = GSAP_PORTRAIT_DELAY;
    if (mode === "higgsfield") {
      portraitDelay = VIDEO_PORTRAIT_DELAY;
    }

    // sinon 2 timelines se battent au replay
    if (timelineRef.current !== null) {
      timelineRef.current.kill();
      timelineRef.current = null;
    }

    const slideDuration = SLIDE_DURATIONS_SEC[slideIndex] ?? 6.2;

    const ctx = gsap.context(() => {
      const tl = gsap.timeline({
        onComplete: () => {
          // Avance auto entre les slides, mais reste sur la derniere pr laisser cliquer le CTA
          if (!isSingleSlide && slideIndex < totalSlides - 1) {
            setSlideIndex((prev) => {
              if (prev < totalSlides - 1) {
                return prev + 1;
              }
              return prev;
            });
          }
        },
      });
      timelineRef.current = tl;

      const activeBar = progressBarRefs.current[slideIndex];
      if (activeBar !== null && activeBar !== undefined) {
        gsap.set(activeBar, { scaleX: 0, transformOrigin: "left center" });
        tl.to(activeBar, { scaleX: 1, duration: slideDuration, ease: "none" }, 0);
      }

      if (slideIndex !== 0) {
        return;
      }

      if (mode === "gsap") {
        if (gsapRaysRef.current !== null) {
          tl.fromTo(
            gsapRaysRef.current,
            { rotate: -18, opacity: 0 },
            { rotate: 18, opacity: 0.55, duration: slideDuration, ease: "power1.out" },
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
  }, [mode, runKey, slideIndex, totalSlides, isSingleSlide, activeScoreWinner, restartVideoFromStart]);

  function handleTouchStart(event: TouchEvent<HTMLDivElement>) {
    if (isSingleSlide) {
      return;
    }
    const firstTouch = event.touches[0];
    if (firstTouch !== undefined) {
      touchStartXRef.current = firstTouch.clientX;
    }
  }

  function handleTouchEnd(event: TouchEvent<HTMLDivElement>) {
    if (isSingleSlide || touchStartXRef.current === null) {
      return;
    }
    const lastTouch = event.changedTouches[0];
    const startX = touchStartXRef.current;
    touchStartXRef.current = null;
    if (lastTouch === undefined) {
      return;
    }
    const dx = lastTouch.clientX - startX;
    if (dx < -44) {
      goNextSlide();
    } else if (dx > 44) {
      goPrevSlide();
    }
  }

  let modeLabel = "Fond : vidéo Higgsfield";
  let switchButtonLabel = "Fond GSAP pur";
  if (mode === "gsap") {
    modeLabel = "Fond : GSAP pur";
    switchButtonLabel = "Fond vidéo";
  }

  let showVideo = false;
  if (slideIndex === 0 && mode === "higgsfield" && !videoFailed) {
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
    minHeight: "480px",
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

  const progressIndices: number[] = [];
  for (let i = 0; i < totalSlides; i += 1) {
    progressIndices.push(i);
  }

  return (
    <div style={wrapperStyle} aria-modal={ariaModal}>
      {/* Controles de test, seulement sur /story-test */}
      {!isModal && (
        <div
          style={{
            width: "min(100%, 375px)",
            display: "flex",
            flexDirection: "column",
            gap: "8px",
          }}
        >
          <div
            style={{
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

          {!isSingleSlide && (
            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
              {WRAPPED_SLIDE_LABELS.map((label, idx) => {
                let btnClass = "btn-story-test";
                if (slideIndex === idx) {
                  btnClass = "btn-story-test btn-story-test-primary";
                }
                return (
                  <button
                    key={label}
                    type="button"
                    className={btnClass}
                    style={{ flex: 1, padding: "5px 6px", fontSize: "11px" }}
                    onClick={() => goToSlide(idx)}
                  >
                    {idx + 1}. {label}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      <div
        ref={stageRef}
        className="cs-stage"
        style={stageStyle}
        role="dialog"
        aria-label={`Story ${activeStoryLabel}`}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        {/* Zones tactiles gauche/droite facon Story Insta (derriere les liens et la croix) */}
        {!isSingleSlide && (
          <div className="ws-tap-zones" aria-hidden="true">
            <button
              type="button"
              tabIndex={-1}
              className="ws-tap-prev"
              aria-label="Slide précédente"
              onClick={goPrevSlide}
            />
            <button
              type="button"
              tabIndex={-1}
              className="ws-tap-next"
              aria-label="Slide suivante"
              onClick={goNextSlide}
            />
          </div>
        )}

        {/* Calque arriere : video ou fond GSAP sur Slide 0, fond espresso editorial sur Slides 1-3 */}
        {slideIndex === 0 && (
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
        )}

        {slideIndex > 0 && <div className="ws-backdrop-ambient" aria-hidden="true" />}

        {/* Voile pr garder la typo lisible en haut et en bas sur Slide 0 */}
        {slideIndex === 0 && (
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
        )}

        {/* Calque photo Slide 0 : meme repere que la video, remplit 100 % du disque sombre */}
        {slideIndex === 0 && (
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
              {/* eslint-disable-next-line @next/next/no-img-element */}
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
        )}

        {/* Haut : barres de progression segmentees + en-tete / croix */}
        <div style={{ position: "relative", zIndex: 8, pointerEvents: "none" }}>
          <div className="ws-progress-row">
            {progressIndices.map((idx) => (
              <div key={idx} className="ws-progress-track">
                <div
                  ref={(el) => {
                    progressBarRefs.current[idx] = el;
                  }}
                  className="ws-progress-fill"
                />
              </div>
            ))}
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "10px",
            }}
          >
            {slideIndex === 0 && (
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
            )}

            {slideIndex > 0 && (
              <span className="ws-slide-counter tabular-nums">
                Wrapped · {slideIndex + 1} / {totalSlides}
              </span>
            )}

            {isModal && props.onClose !== undefined && (
              <button
                type="button"
                className="cs-close-btn"
                style={{ pointerEvents: "auto" }}
                onClick={(e) => {
                  e.stopPropagation();
                  if (props.onClose !== undefined) {
                    props.onClose();
                  }
                }}
                aria-label="Fermer la story"
              >
                <XIcon size={18} />
              </button>
            )}
          </div>

          {slideIndex === 0 && (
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
          )}
        </div>

        {/* Contenu Slide 0 (bas) */}
        {slideIndex === 0 && (
          <div
            style={{
              position: "relative",
              zIndex: 8,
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
                pointerEvents: "none",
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
                {activeScoreWinner > 0 && (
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
                )}
                {activeScoreWinner === 0 && (
                  <span
                    style={{
                      fontFamily: "'Barlow Condensed', sans-serif",
                      fontSize: "20px",
                      fontWeight: 800,
                      color: "#E8A628",
                      textTransform: "uppercase",
                      letterSpacing: "0.04em",
                    }}
                  >
                    Victoire · Finale
                  </span>
                )}
              </div>
            </div>

            {isSingleSlide && (
              <Link
                ref={footerRef}
                href="/classement"
                className="cs-ranking-link"
                onClick={(e) => {
                  e.stopPropagation();
                  if (props.onClose !== undefined) {
                    props.onClose();
                  }
                }}
              >
                <span>Voir le classement général</span>
                <ArrowRightIcon size={16} />
              </Link>
            )}

            {!isSingleSlide && (
              <button
                type="button"
                className="cs-ranking-link ws-next-pill"
                onClick={(e) => {
                  e.stopPropagation();
                  goNextSlide();
                }}
              >
                <span>Suite · Parcours &amp; Top 5 Elo</span>
                <ArrowRightIcon size={16} />
              </button>
            )}
          </div>
        )}

        {/* Contenu Slides 1, 2, 3 : Santa Coinche Wrapped */}
        {slideIndex === 1 && (
          <WrappedBracketSlide onClose={props.onClose} runKey={runKey} />
        )}
        {slideIndex === 2 && (
          <WrappedLeaderboardSlide onClose={props.onClose} runKey={runKey} />
        )}
        {slideIndex === 3 && (
          <WrappedBadgesSlide onClose={props.onClose} runKey={runKey} />
        )}
      </div>
    </div>
  );
}
