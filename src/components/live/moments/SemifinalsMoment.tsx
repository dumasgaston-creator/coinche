"use client";

import { useEffect, useRef, useState } from "react";
import {
  ensureGsapPlugins,
  gsap,
  prefersReducedMotion,
} from "@/components/live/gsap-plugins";
import { MomentBackdrop } from "@/components/live/moments/MomentBackdrop";
import { createMomentAudioSession } from "@/components/live/moments/moment-audio";
import type { SemifinalsMomentPayload } from "@/components/live/moments/types";
import { SpadeSuitIcon } from "@/components/icons/Icons";

interface SemifinalsMomentProps {
  requestId: string;
  payload: SemifinalsMomentPayload;
  soundEnabled: boolean;
  onComplete: () => void;
  onReplay: () => void;
}

// M4 : Demi-finales — 4 as en fond, ecran partage duel par duel avec parcours, puis zoom arbre
export function SemifinalsMoment(props: SemifinalsMomentProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const progressRef = useRef<HTMLDivElement | null>(null);
  const onCompleteRef = useRef(props.onComplete);
  onCompleteRef.current = props.onComplete;

  const [duelIndex, setDuelIndex] = useState<number>(0);

  const duels = props.payload.duels;
  const activeDuel = duels[duelIndex] ?? duels[0];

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

  // Cadence automatique : duel 1 -> duel 2 -> fin (retour sur colonne demies de l'arbre)
  useEffect(() => {
    setDuelIndex(0);
    if (duels.length === 0) {
      onCompleteRef.current();
      return;
    }

    let perDuelMs = 5400;
    if (prefersReducedMotion()) {
      perDuelMs = 2600;
    }
    const totalMs = perDuelMs * duels.length;

    if (progressRef.current !== null && !prefersReducedMotion()) {
      gsap.fromTo(
        progressRef.current,
        { scaleX: 0 },
        { scaleX: 1, duration: totalMs / 1000, ease: "none" },
      );
    }

    const timers: number[] = [];
    for (let i = 1; i < duels.length; i += 1) {
      const tid = window.setTimeout(() => {
        setDuelIndex(i);
      }, i * perDuelMs);
      timers.push(tid);
    }

    const doneTimer = window.setTimeout(() => {
      onCompleteRef.current();
    }, totalMs);
    timers.push(doneTimer);

    return () => {
      for (const tid of timers) {
        window.clearTimeout(tid);
      }
    };
  }, [props.requestId, duels.length]);

  // Animation d'entree split-screen a chaque changement de duel
  useEffect(() => {
    ensureGsapPlugins();
    const root = rootRef.current;
    if (root === null || prefersReducedMotion()) {
      return;
    }

    const audio = createMomentAudioSession(props.soundEnabled);
    const leftCard = root.querySelector<HTMLElement>(".m4-team-side-left");
    const rightCard = root.querySelector<HTMLElement>(".m4-team-side-right");
    const vsCore = root.querySelector<HTMLElement>(".m4-vs-center");

    const tl = gsap.timeline();
    if (leftCard !== null) {
      tl.fromTo(
        leftCard,
        { opacity: 0, x: -72 },
        { opacity: 1, x: 0, duration: 0.65, ease: "power3.out" },
        0.05,
      );
    }
    if (rightCard !== null) {
      tl.fromTo(
        rightCard,
        { opacity: 0, x: 72 },
        { opacity: 1, x: 0, duration: 0.65, ease: "power3.out" },
        0.05,
      );
    }
    if (vsCore !== null) {
      tl.fromTo(
        vsCore,
        { opacity: 0, scale: 0.6 },
        { opacity: 1, scale: 1, duration: 0.45, ease: "back.out(1.8)" },
        0.25,
      );
    }
    tl.call(
      () => {
        audio.playTiebreakerSting();
      },
      [],
      0.28,
    );

    return () => {
      tl.kill();
      audio.stopAll();
    };
  }, [duelIndex, props.requestId, props.soundEnabled]);

  if (activeDuel === undefined) {
    return null;
  }

  return (
    <div
      ref={rootRef}
      className="moment-overlay moment-semis-root"
      role="dialog"
      aria-modal="true"
      aria-label="Présentation des demi-finales"
    >
      <MomentBackdrop variant="semifinals" />

      <div className="moment-stage-shell">
        <header className="moment-header-bar">
          <div className="moment-header-left">
            <span className="moment-kicker">
              <SpadeSuitIcon size={13} className="suit-amber" />
              <span>
                PHASE FINALE · {activeDuel.label.toUpperCase()}
                {props.payload.isDemoData && " (DÉMO)"}
              </span>
            </span>
            <h2 className="moment-headline">
              DEMI-FINALES · {activeDuel.targetScore} POINTS
            </h2>
          </div>

          <div className="m4-duel-pills">
            {duels.map((duel, idx) => (
              <button
                key={duel.matchId}
                type="button"
                className="m4-duel-pill"
                data-active={String(idx === duelIndex)}
                onClick={() => setDuelIndex(idx)}
              >
                {duel.label}
              </button>
            ))}
          </div>
        </header>

        <div className="m4-split-stage">
          {/* Equipe A */}
          <article className="m4-team-side m4-team-side-left">
            <div className="m4-team-top">
              {activeDuel.teamA.seed !== null && (
                <span className="m4-seed-badge tabular-nums">
                  TÊTE #{activeDuel.teamA.seed}
                </span>
              )}
              <span className="m4-pool-tag">{activeDuel.teamA.poolLabel}</span>
            </div>
            <h3 className="m4-team-players">{activeDuel.teamA.players}</h3>
            {activeDuel.teamA.nickname !== null && (
              <p className="m4-team-nick">{activeDuel.teamA.nickname}</p>
            )}

            <div className="m4-journey-grid">
              <div className="m4-journey-item">
                <span className="m4-journey-label">Classement poule</span>
                <strong className="m4-journey-val">
                  {activeDuel.teamA.poolRankLabel}
                </strong>
              </div>
              <div className="m4-journey-item">
                <span className="m4-journey-label">Points cumulés</span>
                <strong className="m4-journey-val tabular-nums">
                  {activeDuel.teamA.pointsScored.toLocaleString("fr-FR")} pts
                </strong>
              </div>
              <div className="m4-journey-item m4-journey-wide">
                <span className="m4-journey-label">Parcours</span>
                <strong className="m4-journey-val">
                  {activeDuel.teamA.roundsPassedLabel}
                </strong>
              </div>
            </div>
          </article>

          {/* Centre VS */}
          <div className="m4-vs-center">
            <span className="m4-vs-badge">VS</span>
            <span className="m4-vs-target tabular-nums">
              {activeDuel.targetScore} PTS
            </span>
            {activeDuel.tableNumber !== null && (
              <span className="m4-vs-table tabular-nums">
                Table {activeDuel.tableNumber}
              </span>
            )}
          </div>

          {/* Equipe B */}
          <article className="m4-team-side m4-team-side-right">
            <div className="m4-team-top">
              {activeDuel.teamB.seed !== null && (
                <span className="m4-seed-badge tabular-nums">
                  TÊTE #{activeDuel.teamB.seed}
                </span>
              )}
              <span className="m4-pool-tag">{activeDuel.teamB.poolLabel}</span>
            </div>
            <h3 className="m4-team-players">{activeDuel.teamB.players}</h3>
            {activeDuel.teamB.nickname !== null && (
              <p className="m4-team-nick">{activeDuel.teamB.nickname}</p>
            )}

            <div className="m4-journey-grid">
              <div className="m4-journey-item">
                <span className="m4-journey-label">Classement poule</span>
                <strong className="m4-journey-val">
                  {activeDuel.teamB.poolRankLabel}
                </strong>
              </div>
              <div className="m4-journey-item">
                <span className="m4-journey-label">Points cumulés</span>
                <strong className="m4-journey-val tabular-nums">
                  {activeDuel.teamB.pointsScored.toLocaleString("fr-FR")} pts
                </strong>
              </div>
              <div className="m4-journey-item m4-journey-wide">
                <span className="m4-journey-label">Parcours</span>
                <strong className="m4-journey-val">
                  {activeDuel.teamB.roundsPassedLabel}
                </strong>
              </div>
            </div>
          </article>
        </div>

        <footer className="moment-footer-bar">
          <div className="moment-footer-progress">
            <div ref={progressRef} className="moment-footer-progress-fill" />
          </div>
          <div className="moment-footer-actions">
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
              Voir l&apos;arbre (Échap)
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
