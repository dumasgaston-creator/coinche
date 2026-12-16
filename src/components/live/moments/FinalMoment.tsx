"use client";

import { useEffect, useRef, useState } from "react";
import {
  ensureGsapPlugins,
  gsap,
  prefersReducedMotion,
} from "@/components/live/gsap-plugins";
import { MomentBackdrop } from "@/components/live/moments/MomentBackdrop";
import { createMomentAudioSession } from "@/components/live/moments/moment-audio";
import type {
  DemoFinalVariant,
  FinalMomentPayload,
} from "@/components/live/moments/types";
import { TrophyIcon } from "@/components/icons/Icons";

interface FinalMomentProps {
  requestId: string;
  payload: FinalMomentPayload;
  soundEnabled: boolean;
  onComplete: () => void;
  onReplay: () => void;
  onSelectMode?: (mode: DemoFinalVariant) => void;
}

interface SuitParticle {
  id: number;
  kind: "spade" | "heart" | "diamond" | "club";
  leftPct: number;
  sizePx: number;
  color: string;
  delaySec: number;
  durationSec: number;
  driftX: number;
}

const SUIT_PARTICLES: readonly SuitParticle[] = [
  { id: 1, kind: "spade", leftPct: 6, sizePx: 26, color: "#E8A628", delaySec: 0, durationSec: 4.8, driftX: 28 },
  { id: 2, kind: "heart", leftPct: 14, sizePx: 22, color: "#A64622", delaySec: 0.7, durationSec: 5.2, driftX: -24 },
  { id: 3, kind: "diamond", leftPct: 23, sizePx: 24, color: "#F7F2E8", delaySec: 0.3, durationSec: 4.5, driftX: 18 },
  { id: 4, kind: "club", leftPct: 32, sizePx: 28, color: "#E8A628", delaySec: 1.1, durationSec: 5.4, driftX: -20 },
  { id: 5, kind: "spade", leftPct: 41, sizePx: 20, color: "#F7F2E8", delaySec: 0.5, durationSec: 4.9, driftX: 22 },
  { id: 6, kind: "heart", leftPct: 50, sizePx: 26, color: "#A64622", delaySec: 1.4, durationSec: 5.0, driftX: -26 },
  { id: 7, kind: "diamond", leftPct: 59, sizePx: 24, color: "#E8A628", delaySec: 0.2, durationSec: 4.7, driftX: 24 },
  { id: 8, kind: "club", leftPct: 68, sizePx: 22, color: "#2D7D4E", delaySec: 0.9, durationSec: 5.3, driftX: -18 },
  { id: 9, kind: "spade", leftPct: 77, sizePx: 27, color: "#E8A628", delaySec: 0.4, durationSec: 4.6, driftX: 20 },
  { id: 10, kind: "heart", leftPct: 86, sizePx: 23, color: "#A64622", delaySec: 1.2, durationSec: 5.1, driftX: -22 },
  { id: 11, kind: "diamond", leftPct: 93, sizePx: 25, color: "#F7F2E8", delaySec: 0.6, durationSec: 4.8, driftX: 16 },
  { id: 12, kind: "club", leftPct: 19, sizePx: 20, color: "#E8A628", delaySec: 2.1, durationSec: 5.2, driftX: 26 },
  { id: 13, kind: "spade", leftPct: 46, sizePx: 24, color: "#2D7D4E", delaySec: 1.8, durationSec: 4.9, driftX: -24 },
  { id: 14, kind: "diamond", leftPct: 73, sizePx: 22, color: "#A64622", delaySec: 2.3, durationSec: 5.0, driftX: 20 },
];

function SuitGlyphSvg(props: {
  kind: SuitParticle["kind"];
  size: number;
  color: string;
}) {
  if (props.kind === "diamond") {
    return (
      <svg width={props.size} height={props.size} viewBox="0 0 24 24" fill={props.color}>
        <path d="M12 2L20 12L12 22L4 12Z" />
      </svg>
    );
  }
  if (props.kind === "heart") {
    return (
      <svg width={props.size} height={props.size} viewBox="0 0 24 24" fill={props.color}>
        <path d="M12 21s-7.5-4.7-9.2-9.2C1.6 8.6 3.7 5 7.2 5c2 0 3.7 1.1 4.8 2.8C13.1 6.1 14.8 5 16.8 5c3.5 0 5.6 3.6 4.4 6.8C19.5 16.3 12 21 12 21z" />
      </svg>
    );
  }
  if (props.kind === "club") {
    return (
      <svg width={props.size} height={props.size} viewBox="0 0 24 24" fill={props.color}>
        <circle cx="12" cy="7.5" r="4" />
        <circle cx="7.5" cy="13" r="4" />
        <circle cx="16.5" cy="13" r="4" />
        <path d="M10.5 14h3l1.2 7h-5.4z" />
      </svg>
    );
  }
  return (
    <svg width={props.size} height={props.size} viewBox="0 0 24 24" fill={props.color}>
      <path d="M12 2C9 6.5 4 9.6 4 13.5c0 2.6 2 4.5 4.4 4.5 1.4 0 2.4-.5 3.1-1.3L10.3 22h3.4l-1.2-5.3c.7.8 1.7 1.3 3.1 1.3 2.4 0 4.4-1.9 4.4-4.5C20 9.6 15 6.5 12 2z" />
    </svg>
  );
}

// M5 : Grande Finale (1000 pts) -> Victoire (photo + pluie d'enseignes SVG) -> Stats de soiree
export function FinalMoment(props: FinalMomentProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const progressRef = useRef<HTMLDivElement | null>(null);
  const onCompleteRef = useRef(props.onComplete);
  onCompleteRef.current = props.onComplete;

  const [championStep, setChampionStep] = useState<"ceremony" | "stats">(
    "ceremony",
  );

  const duel = props.payload.duel;
  let championTeam = duel.teamA;
  if (duel.winnerSide === "b") {
    championTeam = duel.teamB;
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCompleteRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  // Cadence de la Finale (intro 1000 pts ou ceremonie champion -> stats)
  useEffect(() => {
    ensureGsapPlugins();
    const root = rootRef.current;
    if (root === null) {
      return;
    }

    const reduced = prefersReducedMotion();
    const audio = createMomentAudioSession(props.soundEnabled);
    setChampionStep("ceremony");

    let totalSec = 7.5;
    if (props.payload.mode === "champion") {
      totalSec = 14.5;
    }
    if (reduced) {
      totalSec = 4.5;
    }

    if (progressRef.current !== null && !reduced) {
      gsap.fromTo(
        progressRef.current,
        { scaleX: 0 },
        { scaleX: 1, duration: totalSec, ease: "none" },
      );
    }

    const timers: number[] = [];

    if (props.payload.mode === "champion") {
      audio.playQualifiedReveal();

      // Pluie d'enseignes SVG (zero confetti generique)
      if (!reduced) {
        const drops = Array.from(
          root.querySelectorAll<HTMLElement>(".m5-suit-drop"),
        );
        drops.forEach((el, idx) => {
          const spec = SUIT_PARTICLES[idx];
          if (spec === undefined) {
            return;
          }
          gsap.fromTo(
            el,
            { y: -60, x: 0, rotation: -15, opacity: 0 },
            {
              y: window.innerHeight + 80,
              x: spec.driftX,
              rotation: 195,
              opacity: 0.9,
              duration: spec.durationSec,
              delay: spec.delaySec,
              repeat: -1,
              ease: "none",
            },
          );
        });
      }

      const switchMs = Math.round(totalSec * 520);
      timers.push(
        window.setTimeout(() => {
          setChampionStep("stats");
        }, switchMs),
      );
    } else {
      audio.playTiebreakerSting();
    }

    timers.push(
      window.setTimeout(() => {
        onCompleteRef.current();
      }, Math.round(totalSec * 1000)),
    );

    return () => {
      for (const tid of timers) {
        window.clearTimeout(tid);
      }
      gsap.killTweensOf(root.querySelectorAll(".m5-suit-drop"));
      audio.stopAll();
    };
  }, [props.requestId, props.payload.mode, props.soundEnabled]);

  return (
    <div
      ref={rootRef}
      className="moment-overlay moment-final-root"
      role="dialog"
      aria-modal="true"
      aria-label="Grande Finale Coinch'Eirb"
    >
      <MomentBackdrop variant="final" />

      {/* Pluie d'enseignes SVG pendant la ceremonie champion */}
      {props.payload.mode === "champion" && (
        <div className="m5-suit-rain-layer" aria-hidden="true">
          {SUIT_PARTICLES.map((p) => (
            <div
              key={p.id}
              className="m5-suit-drop"
              style={{ left: `${p.leftPct}%` }}
            >
              <SuitGlyphSvg kind={p.kind} size={p.sizePx} color={p.color} />
            </div>
          ))}
        </div>
      )}

      <div className="moment-stage-shell">
        <header className="moment-header-bar">
          <div className="moment-header-left">
            <span className="moment-kicker">
              <TrophyIcon size={14} className="suit-amber" />
              <span>
                GRANDE FINALE · 1000 POINTS
                {props.payload.isDemoData && " (DÉMO)"}
              </span>
            </span>
            <h2 className="moment-headline">
              {props.payload.mode === "intro" && "LE DUEL POUR LE TITRE"}
              {props.payload.mode === "champion" &&
                championStep === "ceremony" &&
                "CHAMPIONS DE LA SOIRÉE"}
              {props.payload.mode === "champion" &&
                championStep === "stats" &&
                "BILAN OFFICIEL DE LA SOIRÉE"}
            </h2>
          </div>

          {props.onSelectMode !== undefined && (
            <div className="m4-duel-pills">
              <button
                type="button"
                className="m4-duel-pill"
                data-active={String(props.payload.mode === "intro")}
                onClick={() => props.onSelectMode?.("intro")}
              >
                Intro 1000 pts
              </button>
              <button
                type="button"
                className="m4-duel-pill"
                data-active={String(props.payload.mode === "champion")}
                onClick={() => props.onSelectMode?.("champion")}
              >
                Champions &amp; Stats
              </button>
            </div>
          )}
        </header>

        {/* MODE 1 : INTRO FINALE 1000 PTS */}
        {props.payload.mode === "intro" && (
          <div className="m4-split-stage m5-final-split">
            <article className="m4-team-side m4-team-side-left m5-final-card">
              <div className="m4-team-top">
                {duel.teamA.seed !== null && (
                  <span className="m4-seed-badge tabular-nums">
                    TÊTE #{duel.teamA.seed}
                  </span>
                )}
                <span className="m4-pool-tag">{duel.teamA.poolLabel}</span>
              </div>
              <h3 className="m4-team-players">{duel.teamA.players}</h3>
              {duel.teamA.nickname !== null && (
                <p className="m4-team-nick">{duel.teamA.nickname}</p>
              )}
              <div className="m4-journey-grid">
                <div className="m4-journey-item">
                  <span className="m4-journey-label">Rang poule</span>
                  <strong className="m4-journey-val">
                    {duel.teamA.poolRankLabel}
                  </strong>
                </div>
                <div className="m4-journey-item">
                  <span className="m4-journey-label">Total soirée</span>
                  <strong className="m4-journey-val tabular-nums">
                    {duel.teamA.pointsScored.toLocaleString("fr-FR")} pts
                  </strong>
                </div>
                <div className="m4-journey-item m4-journey-wide">
                  <span className="m4-journey-label">Parcours</span>
                  <strong className="m4-journey-val">
                    {duel.teamA.roundsPassedLabel}
                  </strong>
                </div>
              </div>
            </article>

            <div className="m4-vs-center m5-vs-gold">
              <TrophyIcon size={34} className="suit-amber" />
              <span className="m4-vs-badge">VS</span>
              <span className="m4-vs-target tabular-nums">1000 PTS</span>
            </div>

            <article className="m4-team-side m4-team-side-right m5-final-card">
              <div className="m4-team-top">
                {duel.teamB.seed !== null && (
                  <span className="m4-seed-badge tabular-nums">
                    TÊTE #{duel.teamB.seed}
                  </span>
                )}
                <span className="m4-pool-tag">{duel.teamB.poolLabel}</span>
              </div>
              <h3 className="m4-team-players">{duel.teamB.players}</h3>
              {duel.teamB.nickname !== null && (
                <p className="m4-team-nick">{duel.teamB.nickname}</p>
              )}
              <div className="m4-journey-grid">
                <div className="m4-journey-item">
                  <span className="m4-journey-label">Rang poule</span>
                  <strong className="m4-journey-val">
                    {duel.teamB.poolRankLabel}
                  </strong>
                </div>
                <div className="m4-journey-item">
                  <span className="m4-journey-label">Total soirée</span>
                  <strong className="m4-journey-val tabular-nums">
                    {duel.teamB.pointsScored.toLocaleString("fr-FR")} pts
                  </strong>
                </div>
                <div className="m4-journey-item m4-journey-wide">
                  <span className="m4-journey-label">Parcours</span>
                  <strong className="m4-journey-val">
                    {duel.teamB.roundsPassedLabel}
                  </strong>
                </div>
              </div>
            </article>
          </div>
        )}

        {/* MODE 2A : CEREMONIE CHAMPION + PHOTO */}
        {props.payload.mode === "champion" && championStep === "ceremony" && (
          <div className="m5-champion-stage">
            <div className="m5-champion-photo-frame">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={props.payload.winnerPhotoUrl}
                alt={props.payload.winnerPhotoCaption}
                className="m5-champion-photo"
              />
            </div>

            <div className="m5-champion-details">
              <span className="m5-champion-eyebrow">
                <TrophyIcon size={18} />
                <span>VAINQUEURS COINCH&apos;EIRB</span>
              </span>
              <h3 className="m5-champion-names">{championTeam.players}</h3>
              {championTeam.nickname !== null && (
                <p className="m5-champion-nick">{championTeam.nickname}</p>
              )}
              <div className="m5-champion-score-pill tabular-nums">
                Finale · {props.payload.stats.finalScoreText}
              </div>
              <p className="m5-champion-parcours">
                {championTeam.roundsPassedLabel}
              </p>
            </div>
          </div>
        )}

        {/* MODE 2B : STATS DE FIN DE SOIREE */}
        {props.payload.mode === "champion" && championStep === "stats" && (
          <div className="m5-stats-stage">
            <div className="m5-stats-grid">
              <div className="m5-stat-card">
                <span className="m5-stat-label">Équipes engagées</span>
                <strong className="m5-stat-value tabular-nums">
                  {props.payload.stats.totalTeams}
                </strong>
              </div>
              <div className="m5-stat-card">
                <span className="m5-stat-label">Matchs disputés</span>
                <strong className="m5-stat-value tabular-nums">
                  {props.payload.stats.matchesPlayed}
                </strong>
              </div>
              <div className="m5-stat-card">
                <span className="m5-stat-label">Points marqués ce soir</span>
                <strong className="m5-stat-value tabular-nums">
                  {props.payload.stats.totalPointsScored.toLocaleString("fr-FR")}
                </strong>
              </div>
              <div className="m5-stat-card m5-stat-card-amber">
                <span className="m5-stat-label">Meilleure attaque</span>
                <strong className="m5-stat-value m5-stat-name">
                  {props.payload.stats.bestAttackName}
                </strong>
                <span className="m5-stat-sub tabular-nums">
                  {props.payload.stats.bestAttackPoints.toLocaleString("fr-FR")} pts
                </span>
              </div>
            </div>

            <div className="m5-stats-champion-strip">
              <TrophyIcon size={18} className="suit-amber" />
              <span>
                Champions : <strong>{championTeam.players}</strong> · Finale{" "}
                <strong className="tabular-nums">
                  {props.payload.stats.finalScoreText}
                </strong>
              </span>
            </div>
          </div>
        )}

        <footer className="moment-footer-bar">
          <div className="moment-footer-progress">
            <div ref={progressRef} className="moment-footer-progress-fill" />
          </div>
          <div className="moment-footer-actions">
            {props.payload.mode === "champion" && (
              <button
                type="button"
                className="moment-action-btn"
                onClick={() => {
                  if (championStep === "ceremony") {
                    setChampionStep("stats");
                  } else {
                    setChampionStep("ceremony");
                  }
                }}
              >
                {championStep === "ceremony" && "Voir les stats"}
                {championStep === "stats" && "Voir le podium"}
              </button>
            )}
            <button
              type="button"
              className="moment-action-btn"
              onClick={props.onReplay}
            >
              Rejouer
            </button>
            <button
              type="button"
              className="moment-action-btn moment-action-primary"
              onClick={props.onComplete}
            >
              Fermer (Échap)
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
