"use client";

import { useEffect, useMemo, useRef } from "react";
import {
  ensureGsapPlugins,
  gsap,
  prefersReducedMotion,
  SplitText,
  useGSAP,
} from "@/components/live/gsap-plugins";
import { createMomentAudioSession } from "@/components/live/moments/moment-audio";
import { MomentVideo } from "@/components/live/moments/MomentVideo";
import type {
  DemoRepechageVariant,
  RepechageMomentPayload,
} from "@/components/live/moments/types";
import type { QualifiedTeamSeed } from "@/lib/tournament/types";
import { CheckIcon } from "@/components/icons/Icons";

interface RepechageMomentProps {
  requestId: string;
  payload: RepechageMomentPayload;
  soundEnabled: boolean;
  onComplete: (repechageTeamIds: string[]) => void;
  onReplay: () => void;
  onSelectDemoVariant?: (variant: DemoRepechageVariant) => void;
  activeDemoVariant?: DemoRepechageVariant;
}

interface TiebreakerInfo {
  winnerName: string;
  winnerPoolTotal: number;
  runnerUpName: string;
  runnerUpPoolTotal: number;
}

function formatPoints(value: number): string {
  return value.toLocaleString("fr-FR");
}

function resolvePlayersName(
  team: QualifiedTeamSeed,
  payload: RepechageMomentPayload,
): string {
  const info = payload.teamDisplayById[team.teamId];
  if (info !== undefined && info.players.length > 0) {
    return info.players;
  }
  return team.teamName;
}

function findTiebreaker(
  candidates: QualifiedTeamSeed[],
  payload: RepechageMomentPayload,
): TiebreakerInfo | null {
  const qualified = candidates.filter((c) => c.qualified);
  const eliminated = candidates.filter((c) => !c.qualified);
  if (qualified.length === 0 || eliminated.length === 0) {
    return null;
  }
  const lastQualified = qualified[qualified.length - 1];
  const bestEliminated = eliminated[0];
  if (lastQualified === undefined || bestEliminated === undefined) {
    return null;
  }
  if (
    lastQualified.matchesWon === bestEliminated.matchesWon &&
    lastQualified.pointsScored === bestEliminated.pointsScored
  ) {
    return {
      winnerName: resolvePlayersName(lastQualified, payload),
      winnerPoolTotal: lastQualified.poolTotalPoints,
      runnerUpName: resolvePlayersName(bestEliminated, payload),
      runnerUpPoolTotal: bestEliminated.poolTotalPoints,
    };
  }
  return null;
}

// Construit la sequence d'indices qui tourne vite puis ralentit jusqu'au gagnant
function buildSpinSteps(count: number, targetIndex: number): number[] {
  if (count <= 1) {
    return [0];
  }
  const fullLoops = 4;
  const totalSteps = fullLoops * count + targetIndex + 1;
  const steps: number[] = [];
  for (let i = 0; i < totalSteps; i += 1) {
    steps.push(i % count);
  }
  return steps;
}

export function RepechageMoment(props: RepechageMomentProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const progressFillRef = useRef<HTMLDivElement | null>(null);
  const onCompleteRef = useRef(props.onComplete);
  onCompleteRef.current = props.onComplete;

  // Ordre neutre par poule pour ne pas devoiler le gagnant avant la fin
  const candidates = useMemo(() => {
    return [...props.payload.candidates].sort(
      (a, b) => a.poolNumber - b.poolNumber,
    );
  }, [props.payload.candidates]);

  const qualifiedTeams = useMemo(() => {
    return candidates.filter((c) => c.qualified);
  }, [candidates]);

  const qualifiedIds = useMemo(() => {
    return qualifiedTeams.map((c) => c.teamId);
  }, [qualifiedTeams]);

  const tiebreaker = useMemo(() => {
    return findTiebreaker(props.payload.candidates, props.payload);
  }, [props.payload]);

  // Touche Echap pour quitter et enchaîner sur l'arbre
  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCompleteRef.current(qualifiedIds);
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => {
      window.removeEventListener("keydown", handleKey);
    };
  }, [qualifiedIds]);

  useGSAP(
    () => {
      ensureGsapPlugins();
      const root = containerRef.current;
      if (root === null || candidates.length === 0) {
        return;
      }

      const audio = createMomentAudioSession(props.soundEnabled);
      const reduced = prefersReducedMotion();

      const primaryWinner = qualifiedTeams[0] ?? candidates[0];
      let targetIdx = 0;
      if (primaryWinner !== undefined) {
        const foundIdx = candidates.findIndex(
          (c) => c.teamId === primaryWinner.teamId,
        );
        if (foundIdx >= 0) {
          targetIdx = foundIdx;
        }
      }

      let splitInstance: SplitText | null = null;
      if (!reduced && titleRef.current !== null) {
        try {
          splitInstance = new SplitText(titleRef.current, { type: "chars" });
        } catch {
          splitInstance = null;
        }
      }

      const tl = gsap.timeline({
        onComplete: () => {
          audio.stopAll();
          onCompleteRef.current(qualifiedIds);
        },
      });

      const nameNodes = Array.from(
        root.querySelectorAll<HTMLElement>("[data-candidate-idx]"),
      );
      const listWrapEl = root.querySelector<HTMLElement>("[data-wheel-wrap]");
      const splashEl = root.querySelector<HTMLElement>("[data-splash-layer]");
      const ringOuterEl = root.querySelector<HTMLElement>("[data-splash-ring-outer]");
      const ringInnerEl = root.querySelector<HTMLElement>("[data-splash-ring-inner]");
      const winnerCardEl = root.querySelector<HTMLElement>("[data-winner-reveal]");

      if (splashEl !== null) {
        gsap.set(splashEl, { opacity: 0, pointerEvents: "none" });
      }
      if (ringOuterEl !== null) {
        gsap.set(ringOuterEl, { scale: 0.15, opacity: 0 });
      }
      if (ringInnerEl !== null) {
        gsap.set(ringInnerEl, { scale: 0.1, opacity: 0 });
      }
      if (winnerCardEl !== null) {
        gsap.set(winnerCardEl, { scale: 0.84, opacity: 0, y: 18 });
      }

      // Accessibilite : affichage direct du splash sans rotation
      if (reduced) {
        tl.fromTo(root, { opacity: 0 }, { opacity: 1, duration: 0.35 });
        if (listWrapEl !== null) {
          gsap.set(listWrapEl, { opacity: 0 });
        }
        if (splashEl !== null) {
          gsap.set(splashEl, { opacity: 1 });
        }
        if (winnerCardEl !== null) {
          gsap.set(winnerCardEl, { scale: 1, opacity: 1, y: 0 });
        }
        if (progressFillRef.current !== null) {
          tl.fromTo(
            progressFillRef.current,
            { scaleX: 0 },
            { scaleX: 1, duration: 4.5, ease: "none" },
            0.35,
          );
        }
        tl.to(root, { opacity: 0, duration: 0.4 }, "+=0.1");
        return () => {
          tl.kill();
          audio.stopAll();
        };
      }

      // 1. Entree sobre du fond + titre + noms des candidats
      tl.fromTo(
        root,
        { opacity: 0 },
        { opacity: 1, duration: 0.35, ease: "power2.out" },
      );

      if (splitInstance !== null && splitInstance.chars.length > 0) {
        tl.from(
          splitInstance.chars,
          {
            opacity: 0,
            y: 16,
            duration: 0.32,
            stagger: 0.02,
            ease: "power3.out",
          },
          0.1,
        );
      }

      tl.fromTo(
        nameNodes,
        { opacity: 0, y: 24, scale: 0.94 },
        {
          opacity: 1,
          y: 0,
          scale: 1,
          duration: 0.4,
          stagger: 0.07,
          ease: "power3.out",
        },
        0.25,
      );

      // 2. Rotation / roulette qui tourne vite puis ralentit jusqu'au repeche
      const steps = buildSpinSteps(candidates.length, targetIdx);
      let cursorTime = 0.85;

      steps.forEach((candidateIdx, stepNumber) => {
        const progress = stepNumber / Math.max(1, steps.length - 1);
        // Courbe cubique : rapide au debut (~0.065s), lent sur les derniers sauts (~0.46s)
        const stepDuration = 0.065 + Math.pow(progress, 2.7) * 0.42;
        const isLastStep = stepNumber === steps.length - 1;

        tl.add(() => {
          nameNodes.forEach((node, idx) => {
            if (idx === candidateIdx) {
              node.setAttribute("data-spot", "active");
            } else {
              node.setAttribute("data-spot", "idle");
            }
          });
          audio.playWheelTick(1 - progress * 0.45);
        }, cursorTime);

        const activeNode = nameNodes[candidateIdx];
        if (activeNode !== undefined) {
          let peakScale = 1.07;
          if (isLastStep) {
            peakScale = 1.12;
          }
          tl.fromTo(
            activeNode,
            { scale: 1.01 },
            {
              scale: peakScale,
              duration: Math.min(0.14, stepDuration * 0.65),
              ease: "power2.out",
            },
            cursorTime,
          );
          if (!isLastStep) {
            tl.to(
              activeNode,
              {
                scale: 1,
                duration: Math.min(0.14, stepDuration * 0.45),
                ease: "power2.in",
              },
              cursorTime + stepDuration * 0.55,
            );
          }
        }

        cursorTime += stepDuration;
      });

      // 3. Splash ambre : ils sont repeches !
      const splashStart = cursorTime + 0.22;

      tl.add(() => {
        audio.playQualifiedReveal();
      }, splashStart);

      if (listWrapEl !== null) {
        tl.to(
          listWrapEl,
          {
            opacity: 0,
            scale: 0.92,
            duration: 0.32,
            ease: "power2.in",
          },
          splashStart,
        );
      }

      if (splashEl !== null) {
        tl.to(
          splashEl,
          { opacity: 1, duration: 0.2, ease: "power2.out" },
          splashStart + 0.06,
        );
      }

      if (ringOuterEl !== null) {
        tl.fromTo(
          ringOuterEl,
          { scale: 0.15, opacity: 0.95 },
          { scale: 2.9, opacity: 0, duration: 1.05, ease: "power3.out" },
          splashStart + 0.04,
        );
      }

      if (ringInnerEl !== null) {
        tl.fromTo(
          ringInnerEl,
          { scale: 0.12, opacity: 0.85 },
          { scale: 2.1, opacity: 0, duration: 0.85, ease: "power2.out" },
          splashStart + 0.12,
        );
      }

      if (winnerCardEl !== null) {
        tl.to(
          winnerCardEl,
          {
            scale: 1,
            opacity: 1,
            y: 0,
            duration: 0.52,
            ease: "back.out(1.6)",
          },
          splashStart + 0.14,
        );
      }

      // 4. Maintien du splash puis enchainement direct vers l'arbre
      tl.to({}, { duration: 3.4 });
      tl.to(root, {
        opacity: 0,
        duration: 0.45,
        ease: "power2.in",
      });

      const totalDuration = tl.duration();
      if (progressFillRef.current !== null && totalDuration > 0) {
        tl.fromTo(
          progressFillRef.current,
          { scaleX: 0 },
          { scaleX: 1, duration: totalDuration, ease: "none" },
          0,
        );
      }

      return () => {
        tl.kill();
        if (splitInstance !== null) {
          splitInstance.revert();
        }
        audio.stopAll();
      };
    },
    {
      scope: containerRef,
      dependencies: [
        props.requestId,
        props.payload,
        props.soundEnabled,
        candidates,
        qualifiedTeams,
        qualifiedIds,
      ],
    },
  );

  let badgeLabel = "REPÊCHÉS !";
  if (qualifiedTeams.length === 1) {
    badgeLabel = "REPÊCHÉ !";
  }

  return (
    <div
      ref={containerRef}
      className="m2-moment-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Repêchage"
    >
      <MomentVideo clipId="repechage" opacity={0.42} scrimOpacity={0.56} />

      <div className="m2-moment-stage">
        <header className="m2-moment-header">
          <h2 ref={titleRef} className="m2-moment-title">
            REPÊCHAGE
          </h2>
        </header>

        {/* Zone centrale : noms qui tournent puis splash ambre */}
        <div className="m2-center-arena">
          <div className="m2-wheel-list" data-wheel-wrap="true">
            {candidates.map((team, idx) => {
              const playersName = resolvePlayersName(team, props.payload);
              return (
                <div
                  key={team.teamId}
                  className="m2-candidate-pill"
                  data-candidate-idx={idx}
                  data-spot="idle"
                >
                  <span className="m2-candidate-name">{playersName}</span>
                </div>
              );
            })}
          </div>

          <div className="m2-splash-layer" data-splash-layer="true">
            <div
              className="m2-splash-ring m2-splash-ring-outer"
              data-splash-ring-outer="true"
              aria-hidden="true"
            />
            <div
              className="m2-splash-ring m2-splash-ring-inner"
              data-splash-ring-inner="true"
              aria-hidden="true"
            />

            <div className="m2-winner-reveal" data-winner-reveal="true">
              <span className="m2-winner-badge">
                <CheckIcon size={16} />
                <span>{badgeLabel}</span>
              </span>

              <div className="m2-winner-names">
                {qualifiedTeams.map((team) => {
                  const playersName = resolvePlayersName(team, props.payload);
                  return (
                    <strong key={team.teamId} className="m2-winner-name">
                      {playersName}
                    </strong>
                  );
                })}
              </div>

              {tiebreaker !== null && (
                <p className="m2-winner-tie tabular-nums">
                  Départagé à la force de la poule · {tiebreaker.winnerName} (
                  {formatPoints(tiebreaker.winnerPoolTotal)} pts) &gt;{" "}
                  {tiebreaker.runnerUpName} (
                  {formatPoints(tiebreaker.runnerUpPoolTotal)} pts)
                </p>
              )}

              <span className="m2-winner-next-hint">
                Direction l&apos;arbre final →
              </span>
            </div>
          </div>
        </div>

        <footer className="m2-moment-controls">
          <div className="m2-controls-left">
            {props.payload.isDemoData &&
              props.onSelectDemoVariant !== undefined && (
                <div className="m2-demo-switch">
                  <button
                    type="button"
                    className="m2-ctrl-btn"
                    data-active={String(props.activeDemoVariant === "tie")}
                    onClick={() => props.onSelectDemoVariant?.("tie")}
                  >
                    Égalité
                  </button>
                  <button
                    type="button"
                    className="m2-ctrl-btn"
                    data-active={String(props.activeDemoVariant === "4es")}
                    onClick={() => props.onSelectDemoVariant?.("4es")}
                  >
                    1 repêché
                  </button>
                  <button
                    type="button"
                    className="m2-ctrl-btn"
                    data-active={String(props.activeDemoVariant === "3es")}
                    onClick={() => props.onSelectDemoVariant?.("3es")}
                  >
                    2 repêchés
                  </button>
                </div>
              )}
          </div>

          <div className="m2-controls-right">
            <button
              type="button"
              className="m2-ctrl-btn"
              onClick={props.onReplay}
            >
              Rejouer
            </button>
            <button
              type="button"
              className="m2-ctrl-btn is-dismiss"
              onClick={() => props.onComplete(qualifiedIds)}
            >
              Vers l&apos;arbre (Échap)
            </button>
          </div>
        </footer>
      </div>

      <div className="m2-progress-track" aria-hidden="true">
        <div ref={progressFillRef} className="m2-progress-fill" />
      </div>
    </div>
  );
}
