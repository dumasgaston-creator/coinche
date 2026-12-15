"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { prefersReducedMotion } from "@/components/live/gsap-plugins";

type BackdropMode = "higgsfield" | "gsap";

interface DemoStoryData {
  tournamentLabel: string;
  teamName: string;
  players: [string, string];
  opponentName: string;
  scoreWinner: number;
  scoreLoser: number;
  photoUrl: string;
  rankBefore: number;
  rankAfter: number;
}

const LAST_WINNERS: DemoStoryData = {
  tournamentLabel: "Tournoi Coinch'Eirb · Finale 1000 pts",
  teamName: "Mathis / Showshow",
  players: ["Mathis", "Showshow"],
  opponentName: "Maxence / Ghezzouz",
  scoreWinner: 1000,
  scoreLoser: 890,
  photoUrl: "/assets/vainqueurs/vainqueur-01.jpg",
  rankBefore: 5,
  rankAfter: 1,
};

export interface ChampionsStoryPreviewProps {
  // En mode modal (depuis l'accueil), s'ouvre directement en plein ecran avec bouton Fermer
  modal?: boolean;
  onClose?: () => void;
  photoUrl?: string;
  teamLabel?: string;
  tournamentLabel?: string;
}

// Pop-up Story Champions mobile (video Higgsfield 9:16 + animation GSAP sur les vainqueurs)
export function ChampionsStoryPreview(props: ChampionsStoryPreviewProps) {
  const isModal = props.modal === true;
  const activePhotoUrl = props.photoUrl ?? LAST_WINNERS.photoUrl;
  const activeTeamLabel =
    props.teamLabel ?? `${LAST_WINNERS.players[0]} & ${LAST_WINNERS.players[1]}`;
  const activeTournamentLabel =
    props.tournamentLabel ?? LAST_WINNERS.tournamentLabel;

  const [mode, setMode] = useState<BackdropMode>("higgsfield");
  const [runKey, setRunKey] = useState<number>(0);
  const [displayScore, setDisplayScore] = useState<number>(0);
  const [videoFailed, setVideoFailed] = useState<boolean>(false);
  const [fullscreen, setFullscreen] = useState<boolean>(isModal);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const timelineRef = useRef<gsap.core.Timeline | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const badgeRef = useRef<HTMLDivElement | null>(null);
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const portraitWrapRef = useRef<HTMLDivElement | null>(null);
  const scoreCardRef = useRef<HTMLDivElement | null>(null);
  const footerRef = useRef<HTMLDivElement | null>(null);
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
      // Ignore si les metadonnees ne sont pas encore pretes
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

  const toggleFullscreen = useCallback(() => {
    setFullscreen((prev) => !prev);
  }, []);

  useEffect(() => {
    if (!isModal || props.onClose === undefined) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && props.onClose !== undefined) {
        props.onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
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
      setDisplayScore(LAST_WINNERS.scoreWinner);
      return;
    }

    setDisplayScore(0);

    // En mode video, on cale l'apparition de la photo sur l'ouverture de l'anneau d'or (~2.0s)
    let portraitDelay = 0.45;
    if (mode === "higgsfield") {
      portraitDelay = 2.05;
    }

    if (timelineRef.current !== null) {
      timelineRef.current.kill();
      timelineRef.current = null;
    }

    const ctx = gsap.context(() => {
      const tl = gsap.timeline();
      timelineRef.current = tl;

      // Barre de progression story unique (5.5s)
      if (progressBarRef.current !== null) {
        gsap.set(progressBarRef.current, { scaleX: 0, transformOrigin: "left center" });
        tl.to(
          progressBarRef.current,
          { scaleX: 1, duration: 5.5, ease: "none" },
          0,
        );
      }

      // Fond GSAP pur (quand on compare sans video)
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
            { scale: 0.72, opacity: 0 },
            { scale: 1, opacity: 1, duration: 0.85, ease: "expo.out" },
            0.25,
          );
        }
      }

      // Badge haut
      if (badgeRef.current !== null) {
        gsap.set(badgeRef.current, { y: -14, opacity: 0 });
        tl.to(
          badgeRef.current,
          { y: 0, opacity: 1, duration: 0.45, ease: "power3.out" },
          0.2,
        );
      }

      // Titre CHAMPIONS
      if (titleRef.current !== null) {
        gsap.set(titleRef.current, { y: 24, opacity: 0, letterSpacing: "0.18em" });
        tl.to(
          titleRef.current,
          {
            y: 0,
            opacity: 1,
            letterSpacing: "0.06em",
            duration: 0.65,
            ease: "expo.out",
          },
          0.35,
        );
      }

      // Photo des derniers vainqueurs dans l'anneau central
      if (portraitWrapRef.current !== null) {
        gsap.set(portraitWrapRef.current, {
          xPercent: -50,
          yPercent: -50,
          scale: 0.42,
          opacity: 0,
          rotate: -4,
        });
        tl.to(
          portraitWrapRef.current,
          {
            xPercent: -50,
            yPercent: -50,
            scale: 1,
            opacity: 1,
            rotate: 0,
            duration: 0.78,
            ease: "back.out(1.45)",
          },
          portraitDelay,
        );
      }

      // Bloc noms + score qui grimpe en tabular-nums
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
            value: LAST_WINNERS.scoreWinner,
            duration: 0.9,
            ease: "power2.out",
            onUpdate: () => {
              setDisplayScore(Math.round(scoreState.value));
            },
          },
          portraitDelay + 0.45,
        );
      }

      // Pied de story (evolution classement general)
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
  }, [mode, runKey, restartVideoFromStart]);

  let modeLabel = "Fond : Vidéo Higgsfield (9:16)";
  let switchButtonLabel = "Fond GSAP pur";
  if (mode === "gsap") {
    modeLabel = "Fond : GSAP pur (0 crédit)";
    switchButtonLabel = "Fond vidéo";
  }

  let fullscreenLabel = "Plein écran";
  if (fullscreen) {
    fullscreenLabel = "Réduire";
  }

  let showVideo = false;
  if (mode === "higgsfield" && !videoFailed) {
    showVideo = true;
  }

  let wrapperStyle: React.CSSProperties = {
    width: "100%",
    maxWidth: "100%",
    minHeight: "calc(100dvh - 132px)",
    backgroundColor: "#161210",
    color: "#FFFDF8",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "flex-start",
    padding: "12px 12px 18px",
    gap: "10px",
    fontFamily: "'Plus Jakarta Sans', sans-serif",
  };

  let stageStyle: React.CSSProperties = {
    position: "relative",
    height: "min(620px, calc(100dvh - 235px))",
    minHeight: "440px",
    aspectRatio: "9 / 16",
    maxWidth: "calc(100vw - 24px)",
    borderRadius: "18px",
    overflow: "hidden",
    backgroundColor: "#161210",
    border: "1px solid rgba(232, 166, 40, 0.28)",
    display: "flex",
    flexDirection: "column",
    justifyContent: "space-between",
    padding: "14px 16px 16px",
  };

  if (fullscreen) {
    wrapperStyle = {
      position: "fixed",
      inset: 0,
      zIndex: 80,
      backgroundColor: "#161210",
      color: "#FFFDF8",
      display: "flex",
      flexDirection: "column",
      alignItems: "center",
      justifyContent: "center",
      padding: "10px 10px env(safe-area-inset-bottom, 12px)",
      gap: "10px",
      fontFamily: "'Plus Jakarta Sans', sans-serif",
    };

    stageStyle = {
      position: "relative",
      height: "calc(100dvh - 76px)",
      aspectRatio: "9 / 16",
      maxWidth: "calc(100vw - 20px)",
      borderRadius: "18px",
      overflow: "hidden",
      backgroundColor: "#161210",
      border: "1px solid rgba(232, 166, 40, 0.28)",
      display: "flex",
      flexDirection: "column",
      justifyContent: "space-between",
      padding: "14px 16px 18px",
    };
  }

  return (
    <div style={wrapperStyle}>
      {/* Barre de controle hors-story pour tester et comparer */}
      <div
        style={{
          width: "100%",
          maxWidth: "410px",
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

        <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
          <button
            type="button"
            onClick={replay}
            style={{
              backgroundColor: "#E8A628",
              color: "#161210",
              border: "none",
              borderRadius: "8px",
              padding: "7px 11px",
              fontSize: "12px",
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            Rejouer
          </button>
          <button
            type="button"
            onClick={toggleMode}
            style={{
              backgroundColor: "#221B17",
              color: "#FFFDF8",
              border: "1px solid rgba(232, 166, 40, 0.45)",
              borderRadius: "8px",
              padding: "7px 10px",
              fontSize: "12px",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            {switchButtonLabel}
          </button>
          {!isModal && (
            <button
              type="button"
              onClick={toggleFullscreen}
              style={{
                backgroundColor: "#221B17",
                color: "#FFFDF8",
                border: "1px solid rgba(255, 253, 248, 0.22)",
                borderRadius: "8px",
                padding: "7px 10px",
                fontSize: "12px",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              {fullscreenLabel}
            </button>
          )}
          {isModal && props.onClose !== undefined && (
            <button
              type="button"
              onClick={props.onClose}
              aria-label="Fermer la story"
              style={{
                backgroundColor: "#221B17",
                color: "#FFFDF8",
                border: "1px solid rgba(255, 253, 248, 0.35)",
                borderRadius: "8px",
                padding: "7px 11px",
                fontSize: "12px",
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              ✕ Fermer
            </button>
          )}
        </div>
      </div>

      {/* Cadre story mobile */}
      <div ref={stageRef} style={stageStyle}>
        {/* Couche A : video Higgsfield OU fond GSAP pur (element conserve entre replays) */}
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
            style={{
              position: "absolute",
              inset: 0,
              width: "100%",
              height: "100%",
              objectFit: "cover",
              zIndex: 0,
              pointerEvents: "none",
            }}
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
              zIndex: 0,
              background:
                "radial-gradient(circle at 50% 48%, rgba(166, 70, 34, 0.45) 0%, #161210 72%)",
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
                width: "84%",
                aspectRatio: "1 / 1",
                transform: "translate(-50%, -50%)",
                borderRadius: "999px",
                border: "2px solid rgba(232, 166, 40, 0.85)",
                boxShadow: "0 0 0 10px rgba(232, 166, 40, 0.08)",
              }}
            />
          </div>
        )}

        {/* Voile leger pour garder la typo lisible */}
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            inset: 0,
            zIndex: 1,
            background:
              "linear-gradient(180deg, rgba(22,18,16,0.72) 0%, rgba(22,18,16,0.08) 32%, rgba(22,18,16,0.12) 66%, rgba(22,18,16,0.88) 100%)",
            pointerEvents: "none",
          }}
        />

        {/* Haut de story : 1 seule barre pour la seule story active */}
        <div style={{ position: "relative", zIndex: 2 }}>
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
              style={{
                width: "100%",
                height: "100%",
                backgroundColor: "#E8A628",
              }}
            />
          </div>

          <div
            ref={badgeRef}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "4px 10px",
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
            <span>{activeTournamentLabel}</span>
          </div>

          <h1
            ref={titleRef}
            style={{
              margin: "8px 0 0",
              fontFamily: "'Barlow Condensed', sans-serif",
              fontSize: "38px",
              lineHeight: 0.94,
              fontWeight: 800,
              textTransform: "uppercase",
              color: "#FFFDF8",
            }}
          >
            Champions
          </h1>
        </div>

        {/* Centre : photo des derniers vainqueurs calee dans le vrai anneau d'or */}
        <div
          ref={portraitWrapRef}
          style={{
            position: "absolute",
            top: "50%",
            left: "50%",
            width: "86%",
            aspectRatio: "1 / 1",
            borderRadius: "999px",
            overflow: "hidden",
            backgroundColor: "#221B17",
            zIndex: 2,
          }}
        >
          <img
            src={activePhotoUrl}
            alt={`Photo des derniers vainqueurs ${activeTeamLabel}`}
            style={{
              width: "100%",
              height: "100%",
              objectFit: "cover",
              objectPosition: "center 25%",
              display: "block",
            }}
          />
        </div>

        {/* Bas : equipe gagnante, score final en tabular-nums, gain au classement general */}
        <div style={{ position: "relative", zIndex: 2, display: "flex", flexDirection: "column", gap: "8px" }}>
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
                vs {LAST_WINNERS.opponentName}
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
                {displayScore} – {LAST_WINNERS.scoreLoser}
              </span>
            </div>
          </div>

          <div
            ref={footerRef}
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              padding: "8px 12px",
              borderRadius: "10px",
              backgroundColor: "rgba(45, 125, 78, 0.24)",
              border: "1px solid rgba(45, 125, 78, 0.65)",
              fontSize: "12px",
              fontWeight: 700,
              color: "#FFFDF8",
            }}
          >
            <span>Classement général annuel</span>
            <span style={{ color: "#E8A628", fontVariantNumeric: "tabular-nums" }}>
              #{LAST_WINNERS.rankBefore} → #{LAST_WINNERS.rankAfter} (+{LAST_WINNERS.rankBefore - LAST_WINNERS.rankAfter})
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
