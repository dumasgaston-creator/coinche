"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ensureGsapPlugins,
  gsap,
  prefersReducedMotion,
} from "@/components/live/gsap-plugins";
import { MomentBackdrop } from "@/components/live/moments/MomentBackdrop";
import { createMomentAudioSession } from "@/components/live/moments/moment-audio";
import type { VerdictMomentPayload } from "@/components/live/moments/types";
import { CheckIcon } from "@/components/icons/Icons";

interface VerdictMomentProps {
  requestId: string;
  payload: VerdictMomentPayload;
  soundEnabled: boolean;
  onComplete: () => void;
  onReplay: () => void;
}

// M1 : Verdict des poules — poules en cascade, tampon vert #2D7D4E, compteur de qualifies
export function VerdictMoment(props: VerdictMomentProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const progressRef = useRef<HTMLDivElement | null>(null);
  const onCompleteRef = useRef(props.onComplete);
  onCompleteRef.current = props.onComplete;

  const [revealedCount, setRevealedCount] = useState<number>(0);

  const qualifiedSet = useMemo(() => {
    return new Set<string>(props.payload.qualifiedIds);
  }, [props.payload.qualifiedIds]);

  const wildcardSet = useMemo(() => {
    return new Set<string>(props.payload.wildcardIds);
  }, [props.payload.wildcardIds]);

  // Echap pour quitter proprement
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

  useEffect(() => {
    ensureGsapPlugins();
    const root = rootRef.current;
    if (root === null) {
      return;
    }

    const reduced = prefersReducedMotion();
    const audio = createMomentAudioSession(props.soundEnabled);
    let cancelled = false;

    const cols = Array.from(
      root.querySelectorAll<HTMLElement>(".m1-pool-col"),
    );
    const qualifiedRows = Array.from(
      root.querySelectorAll<HTMLElement>('.m1-team-row[data-qualified="true"]'),
    );
    const eliminatedRows = Array.from(
      root.querySelectorAll<HTMLElement>('.m1-team-row[data-qualified="false"]'),
    );

    if (reduced) {
      setRevealedCount(props.payload.totalQualifiedCount);
      const timerId = window.setTimeout(() => {
        if (!cancelled) {
          onCompleteRef.current();
        }
      }, 4000);
      return () => {
        cancelled = true;
        window.clearTimeout(timerId);
        audio.stopAll();
      };
    }

    setRevealedCount(0);

    // Prepare etat initial
    gsap.set(cols, { opacity: 0, y: 36 });
    qualifiedRows.forEach((row) => {
      const stamp = row.querySelector<HTMLElement>(".m1-stamp");
      if (stamp !== null) {
        gsap.set(stamp, { opacity: 0, scale: 1.55, rotation: -12 });
      }
    });

    const tl = gsap.timeline({
      onComplete: () => {
        if (!cancelled) {
          onCompleteRef.current();
        }
      },
    });

    // 1. Arrivee des poules en cascade
    tl.to(
      cols,
      {
        opacity: 1,
        y: 0,
        duration: 0.62,
        stagger: 0.14,
        ease: "power3.out",
      },
      0.2,
    );

    // 2. Tamponnage des qualifies ligne par ligne + compteur en direct
    const startRevealAt = 0.2 + cols.length * 0.14 + 0.45;
    qualifiedRows.forEach((row, idx) => {
      const at = startRevealAt + idx * 0.22;
      const stamp = row.querySelector<HTMLElement>(".m1-stamp");
      const isWildcard = row.getAttribute("data-wildcard") === "true";

      tl.call(
        () => {
          if (cancelled) {
            return;
          }
          setRevealedCount(idx + 1);
          if (isWildcard) {
            audio.playQualifiedReveal();
          } else {
            audio.playCardDealTick(idx);
          }
        },
        [],
        at,
      );

      let rowBorderColor = "#2D7D4E";
      let rowBgColor = "rgba(45, 125, 78, 0.24)";
      if (isWildcard) {
        rowBorderColor = "#E8A628";
        rowBgColor = "rgba(232, 166, 40, 0.22)";
      }

      tl.to(
        row,
        {
          borderColor: rowBorderColor,
          backgroundColor: rowBgColor,
          duration: 0.24,
          ease: "power2.out",
        },
        at,
      );

      if (stamp !== null) {
        tl.to(
          stamp,
          {
            opacity: 1,
            scale: 1,
            rotation: -3,
            duration: 0.28,
            ease: "back.out(2.2)",
          },
          at + 0.03,
        );
      }
    });

    // 3. Estompage des elimines
    const elimAt = startRevealAt + qualifiedRows.length * 0.22 + 0.25;
    if (eliminatedRows.length > 0) {
      tl.to(
        eliminatedRows,
        {
          opacity: 0.34,
          duration: 0.55,
          stagger: 0.06,
          ease: "power2.out",
        },
        elimAt,
      );
      tl.call(
        () => {
          if (!cancelled) {
            audio.playEliminatedFlip();
          }
        },
        [],
        elimAt,
      );
    }

    // Maintien final pour lecture a 10m
    tl.to({}, { duration: 4.0 });

    const totalSec = tl.duration();
    if (progressRef.current !== null && totalSec > 0) {
      gsap.fromTo(
        progressRef.current,
        { scaleX: 0 },
        { scaleX: 1, duration: totalSec, ease: "none" },
      );
    }

    return () => {
      cancelled = true;
      tl.kill();
      audio.stopAll();
    };
  }, [props.requestId, props.payload, props.soundEnabled]);

  return (
    <div
      ref={rootRef}
      className="moment-overlay moment-verdict-root"
      role="dialog"
      aria-modal="true"
      aria-label="Verdict des poules"
    >
      <MomentBackdrop variant="verdict" />

      <div className="moment-stage-shell">
        <header className="moment-header-bar">
          <div className="moment-header-left">
            <span className="moment-kicker">
              FIN DES POULES · VERDICT OFFICIEL
              {props.payload.isDemoData && " (DÉMO)"}
            </span>
            <h2 className="moment-headline">
              LES QUALIFIÉS POUR LA PHASE FINALE
            </h2>
          </div>

          <div className="m1-counter-box" aria-live="polite">
            <span className="m1-counter-value tabular-nums">
              {revealedCount}
            </span>
            <span className="m1-counter-label">
              / {props.payload.totalQualifiedCount} QUALIFIÉS
            </span>
          </div>
        </header>

        <div
          className="m1-pools-grid"
          style={{
            gridTemplateColumns: `repeat(${Math.max(1, props.payload.pools.length)}, minmax(0, 1fr))`,
          }}
        >
          {props.payload.pools.map((pool) => (
            <section key={pool.poolNumber} className="m1-pool-col">
              <header className="m1-pool-head">
                <h3>{pool.poolLabel}</h3>
                <span className="m1-pool-total tabular-nums">
                  {pool.poolTotalPoints.toLocaleString("fr-FR")} pts
                </span>
              </header>

              <div className="m1-pool-rows">
                {pool.standings.map((row) => {
                  const isQualified = qualifiedSet.has(row.teamId);
                  const isWildcard = wildcardSet.has(row.teamId);
                  const display = props.payload.teamDisplayById[row.teamId];
                  const primaryName = display?.players ?? row.teamName;

                  let badgeLabel = "ÉLIMINÉ";
                  if (isWildcard) {
                    badgeLabel = "REPÊCHÉ";
                  } else if (isQualified) {
                    badgeLabel = "QUALIFIÉ";
                  }

                  return (
                    <div
                      key={row.teamId}
                      className="m1-team-row"
                      data-qualified={String(isQualified)}
                      data-wildcard={String(isWildcard)}
                    >
                      <div className="m1-team-main">
                        <span className="m1-rank-pill tabular-nums">
                          {row.poolRank}
                        </span>
                        <span className="m1-team-name">{primaryName}</span>
                      </div>

                      <div className="m1-team-right">
                        <span className="m1-team-pts tabular-nums">
                          {row.pointsScored}
                        </span>
                        {isQualified && (
                          <span
                            className="m1-stamp"
                            data-wildcard={String(isWildcard)}
                          >
                            <CheckIcon size={11} />
                            <span>{badgeLabel}</span>
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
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
              Passer (Échap)
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
