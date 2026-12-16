"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { MatchPhase } from "@/types/database";
import type { LiveBracketMatchView } from "@/components/live/types";
import type {
  BracketAdvancePayload,
  LiveMomentRequest,
} from "@/components/live/moments/types";
import {
  computeMatchProgress,
  findRepechageMatchup,
} from "@/components/live/bracket-motion";
import {
  ensureGsapPlugins,
  Flip,
  gsap,
  prefersReducedMotion,
} from "@/components/live/gsap-plugins";
import { createMomentAudioSession } from "@/components/live/moments/moment-audio";
import { CheckIcon, SpadeSuitIcon, TrophyIcon } from "@/components/icons/Icons";

interface BracketViewProps {
  matches: LiveBracketMatchView[];
  posterUrl?: string;
  winnerPhotoUrl?: string;
  tournamentTitle?: string;
  repechageTeamIds?: string[];
  focusPhase?: "semifinals" | "final" | null;
  activeBracketMoment?: LiveMomentRequest | null;
  queuedBracketCount?: number;
  soundEnabled?: boolean;
  isDemoBracket?: boolean;
  onBracketMomentComplete?: () => void;
  onTriggerDeal?: () => void;
  onTriggerRepechageRoute?: () => void;
  onSimulateMatchFinish?: () => void;
  onSimulateBurstFinish?: () => void;
  onResetDemoBracket?: () => void;
}

interface BracketColumnMeta {
  phase: Exclude<MatchPhase, "pool">;
  label: string;
  targetLabel: string;
}

interface ConnectorGeometry {
  matchId: string;
  nextMatchId: string;
  nextMatchSlot: "team_a" | "team_b";
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  d: string;
  isWon: boolean;
  isActive: boolean;
}

interface RepechageRouteGeometry {
  d: string;
  startX: number;
  startY: number;
  ctrlX: number;
  ctrlY: number;
  endX: number;
  endY: number;
  matchId: string;
  repechageName: string;
  opponentName: string;
  seedRepechage: number | null;
  seedOpponent: number | null;
  tableNumber: number | null;
  targetScore: number;
}

const BRACKET_COLUMNS: readonly BracketColumnMeta[] = [
  { phase: "round_of_16", label: "Huitièmes", targetLabel: "500 pts" },
  { phase: "quarterfinals", label: "Quarts", targetLabel: "600 pts" },
  { phase: "semifinals", label: "Demi-finales", targetLabel: "700 pts" },
  { phase: "final", label: "Grande Finale", targetLabel: "1000 pts" },
];

function formatScoreCell(
  match: LiveBracketMatchView,
  side: "a" | "b",
): string {
  if (match.status === "bye") {
    if (side === "a" && match.winnerTeamId === match.node.teamAId) {
      return "Exempt";
    }
    if (side === "b" && match.winnerTeamId === match.node.teamBId) {
      return "Exempt";
    }
    return "–";
  }
  if (
    match.status === "pending" &&
    match.scoreTeamA === 0 &&
    match.scoreTeamB === 0
  ) {
    return "–";
  }
  if (side === "a") {
    return String(match.scoreTeamA);
  }
  return String(match.scoreTeamB);
}

function groupMatchesIntoPairs(
  matches: LiveBracketMatchView[],
): LiveBracketMatchView[][] {
  const pairs: LiveBracketMatchView[][] = [];
  for (let i = 0; i < matches.length; i += 2) {
    const first = matches[i];
    const second = matches[i + 1];
    if (first !== undefined && second !== undefined) {
      pairs.push([first, second]);
    } else if (first !== undefined) {
      pairs.push([first]);
    }
  }
  return pairs;
}

// Trace un coude orthogonal arrondi entre deux cartes (compatible DrawSVG + MotionPath)
function buildElbowPath(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): string {
  const midX = x1 + (x2 - x1) * 0.5;
  const dy = y2 - y1;
  if (Math.abs(dy) < 2) {
    return `M ${x1.toFixed(1)} ${y1.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)}`;
  }
  const radius = Math.min(10, Math.abs(dy) * 0.45, Math.abs(x2 - x1) * 0.25);
  let signY = 1;
  if (dy < 0) {
    signY = -1;
  }
  const p1x = midX - radius;
  const p2y = y1 + signY * radius;
  const p3y = y2 - signY * radius;
  const p4x = midX + radius;

  return [
    `M ${x1.toFixed(1)} ${y1.toFixed(1)}`,
    `L ${p1x.toFixed(1)} ${y1.toFixed(1)}`,
    `Q ${midX.toFixed(1)} ${y1.toFixed(1)} ${midX.toFixed(1)} ${p2y.toFixed(1)}`,
    `L ${midX.toFixed(1)} ${p3y.toFixed(1)}`,
    `Q ${midX.toFixed(1)} ${y2.toFixed(1)} ${p4x.toFixed(1)} ${y2.toFixed(1)}`,
    `L ${x2.toFixed(1)} ${y2.toFixed(1)}`,
  ].join(" ");
}

// Vue 4 : Arbre vivant temps reel (Flip, DrawSVG, MotionPath, progression, balle de match, route du repeche)
export function BracketView(props: BracketViewProps) {
  const boardRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const routeSvgRef = useRef<SVGSVGElement | null>(null);
  const travellerRef = useRef<HTMLDivElement | null>(null);
  const repechageSparkRef = useRef<HTMLDivElement | null>(null);
  const onCompleteRef = useRef(props.onBracketMomentComplete);
  onCompleteRef.current = props.onBracketMomentComplete;

  const [boardSize, setBoardSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });
  const [connectors, setConnectors] = useState<ConnectorGeometry[]>([]);
  const [travellerPayload, setTravellerPayload] =
    useState<BracketAdvancePayload | null>(null);
  const [activeRoute, setActiveRoute] = useState<RepechageRouteGeometry | null>(
    null,
  );
  const [highlightedMatchId, setHighlightedMatchId] = useState<string | null>(
    null,
  );
  const [secondaryHighlightId, setSecondaryHighlightId] = useState<
    string | null
  >(null);
  const [dealStageLabel, setDealStageLabel] = useState<string | null>(null);
  const [showDeckHub, setShowDeckHub] = useState<boolean>(false);

  const repechageIds = useMemo(() => {
    return props.repechageTeamIds ?? [];
  }, [props.repechageTeamIds]);

  const repechageMatchup = useMemo(() => {
    return findRepechageMatchup(props.matches, repechageIds);
  }, [props.matches, repechageIds]);

  const columnsWithMatches = useMemo(() => {
    return BRACKET_COLUMNS.map((col) => {
      const colMatches = props.matches
        .filter((m) => m.node.phase === col.phase)
        .sort((a, b) => a.node.bracketSlot - b.node.bracketSlot);
      return {
        meta: col,
        matches: colMatches,
      };
    }).filter((entry) => entry.matches.length > 0);
  }, [props.matches]);

  // Mesure exacte des connecteurs SVG a partir des cartes presentes dans le DOM
  const measureConnectors = useCallback(() => {
    const board = boardRef.current;
    if (board === null) {
      return;
    }
    const boardRect = board.getBoundingClientRect();
    if (boardRect.width <= 0 || boardRect.height <= 0) {
      return;
    }

    const scrollLeft = board.scrollLeft;
    const scrollTop = board.scrollTop;
    const width = Math.max(board.scrollWidth, boardRect.width);
    const height = Math.max(board.scrollHeight, boardRect.height);

    const nextConnectors: ConnectorGeometry[] = [];
    for (const match of props.matches) {
      const nextId = match.node.nextMatchTempId;
      const nextSlot = match.node.nextMatchSlot;
      if (nextId === null || nextSlot === null) {
        continue;
      }

      const srcEl = board.querySelector<HTMLElement>(
        `[data-match-card="${match.node.tempId}"]`,
      );
      let dstEl = board.querySelector<HTMLElement>(
        `[data-match-slot="${nextId}:${nextSlot}"]`,
      );
      if (dstEl === null) {
        dstEl = board.querySelector<HTMLElement>(
          `[data-match-card="${nextId}"]`,
        );
      }
      if (srcEl === null || dstEl === null) {
        continue;
      }

      const srcRect = srcEl.getBoundingClientRect();
      const dstRect = dstEl.getBoundingClientRect();

      const x1 = srcRect.right - boardRect.left + scrollLeft;
      const y1 = srcRect.top + srcRect.height * 0.5 - boardRect.top + scrollTop;
      const x2 = dstRect.left - boardRect.left + scrollLeft;
      const y2 = dstRect.top + dstRect.height * 0.5 - boardRect.top + scrollTop;

      const isWon =
        (match.status === "completed" || match.status === "forfeit") &&
        match.winnerTeamId !== null;
      const isActive = match.status === "in_progress";

      nextConnectors.push({
        matchId: match.node.tempId,
        nextMatchId: nextId,
        nextMatchSlot: nextSlot,
        x1,
        y1,
        x2,
        y2,
        d: buildElbowPath(x1, y1, x2, y2),
        isWon,
        isActive,
      });
    }

    setBoardSize({ width, height });
    setConnectors(nextConnectors);
  }, [props.matches]);

  useLayoutEffect(() => {
    measureConnectors();
  }, [measureConnectors]);

  useEffect(() => {
    const board = boardRef.current;
    if (board === null || typeof ResizeObserver === "undefined") {
      return;
    }
    const observer = new ResizeObserver(() => {
      measureConnectors();
    });
    observer.observe(board);
    window.addEventListener("resize", measureConnectors);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measureConnectors);
    };
  }, [measureConnectors]);

  // Calcule la courbe ambre de la route du repeche vers son adversaire
  const buildRepechageRouteGeometry = useCallback(
    (overrideTeamIds?: string[]): RepechageRouteGeometry | null => {
      const board = boardRef.current;
      if (board === null) {
        return null;
      }
      let idsToUse = repechageIds;
      if (overrideTeamIds !== undefined && overrideTeamIds.length > 0) {
        idsToUse = overrideTeamIds;
      }
      const info = findRepechageMatchup(props.matches, idsToUse);
      if (info === null) {
        return null;
      }

      let repSlotKey = "team_b";
      let oppSlotKey = "team_a";
      if (info.repechageSide === "a") {
        repSlotKey = "team_a";
        oppSlotKey = "team_b";
      }
      const repEl = board.querySelector<HTMLElement>(
        `[data-match-slot="${info.matchId}:${repSlotKey}"]`,
      );
      const oppEl = board.querySelector<HTMLElement>(
        `[data-match-slot="${info.matchId}:${oppSlotKey}"]`,
      );
      if (repEl === null || oppEl === null) {
        return null;
      }

      const boardRect = board.getBoundingClientRect();
      const scrollLeft = board.scrollLeft;
      const scrollTop = board.scrollTop;
      const repRect = repEl.getBoundingClientRect();
      const matchObj = props.matches.find((m) => m.node.tempId === info.matchId);
      let targetScore = 500;
      if (matchObj !== undefined) {
        targetScore = matchObj.node.targetScore;
      }

      // Depart au centre du tableau -> arrivee nette au centre de la case du repeche
      const startX = boardRect.width * 0.56;
      const startY = boardRect.height * 0.44;
      const endX =
        repRect.left + repRect.width * 0.5 - boardRect.left + scrollLeft;
      const endY =
        repRect.top + repRect.height * 0.5 - boardRect.top + scrollTop;
      const ctrlX = endX + (startX - endX) * 0.45;
      const ctrlY = Math.min(startY, endY) - 24;

      const d = `M ${startX.toFixed(1)} ${startY.toFixed(1)} Q ${ctrlX.toFixed(1)} ${ctrlY.toFixed(1)} ${endX.toFixed(1)} ${endY.toFixed(1)}`;

      return {
        d,
        startX,
        startY,
        ctrlX,
        ctrlY,
        endX,
        endY,
        matchId: info.matchId,
        repechageName: info.repechageName,
        opponentName: info.opponentName,
        seedRepechage: info.seedRepechage,
        seedOpponent: info.seedOpponent,
        tableNumber: info.tableNumber,
        targetScore,
      };
    },
    [props.matches, repechageIds],
  );

  // Orchestre les 3 moments M3 via la file du MomentDirector
  const activeMoment = props.activeBracketMoment ?? null;
  const activeMomentId = activeMoment?.id ?? null;

  useEffect(() => {
    if (activeMoment === null) {
      return;
    }
    const isM3Moment =
      activeMoment.momentId === "M3_bracket_deal" ||
      activeMoment.momentId === "M3_repechage_route" ||
      activeMoment.momentId === "M3_match_advance";
    if (!isM3Moment) {
      return;
    }

    ensureGsapPlugins();
    const board = boardRef.current;
    if (board === null) {
      onCompleteRef.current?.();
      return;
    }

    const reduced = prefersReducedMotion();
    const audio = createMomentAudioSession(props.soundEnabled ?? false);
    let cancelled = false;
    let mainTimeline: gsap.core.Timeline | null = null;
    const timers: number[] = [];

    const finishMoment = () => {
      if (cancelled) {
        return;
      }
      setTravellerPayload(null);
      setActiveRoute(null);
      setHighlightedMatchId(null);
      setSecondaryHighlightId(null);
      setDealStageLabel(null);
      setShowDeckHub(false);
      onCompleteRef.current?.();
    };

    // --- 1. M3_bracket_deal : Creation guidee en 3 temps (Flip -> DrawSVG -> Route repeche) ---
    if (activeMoment.momentId === "M3_bracket_deal") {
      if (reduced) {
        measureConnectors();
        const doneId = window.setTimeout(finishMoment, 350);
        timers.push(doneId);
        return () => {
          cancelled = true;
          for (const t of timers) {
            window.clearTimeout(t);
          }
          audio.stopAll();
        };
      }

      const r16Cards = Array.from(
        board.querySelectorAll<HTMLElement>(
          '.live-bracket-card[data-phase="round_of_16"]',
        ),
      );
      const laterCards = Array.from(
        board.querySelectorAll<HTMLElement>(
          '.live-bracket-card:not([data-phase="round_of_16"])',
        ),
      );
      const svgEl = svgRef.current;
      let paths: SVGPathElement[] = [];
      if (svgEl !== null) {
        paths = Array.from(
          svgEl.querySelectorAll<SVGPathElement>(
            ".live-bracket-connector-draw",
          ),
        );
      }

      const boardRect = board.getBoundingClientRect();
      const centerX = boardRect.width * 0.5;
      const centerY = boardRect.height * 0.5;

      setShowDeckHub(true);
      setDealStageLabel("1/3 · Distribution des Huitièmes");

      // Depart : les 8 Huitiemes empiles dans le paquet central
      r16Cards.forEach((card, idx) => {
        const rect = card.getBoundingClientRect();
        const dx = centerX - (rect.left - boardRect.left + rect.width * 0.5);
        const dy = centerY - (rect.top - boardRect.top + rect.height * 0.5);
        const tilt = ((idx % 5) - 2) * 2.5;
        gsap.set(card, {
          x: dx,
          y: dy,
          scale: 0.78,
          rotation: tilt,
          zIndex: r16Cards.length - idx + 10,
        });
      });

      const flipState = Flip.getState(r16Cards);

      // Cible : chaque carte retrouve sa vraie case
      r16Cards.forEach((card) => {
        gsap.set(card, {
          clearProps: "x,y,scale,rotation,zIndex",
        });
      });

      gsap.set(laterCards, { opacity: 0, y: 12 });
      if (paths.length > 0) {
        gsap.set(paths, { drawSVG: "0%", opacity: 1 });
      }

      const tl = gsap.timeline({
        onComplete: () => {
          setShowDeckHub(false);
          measureConnectors();
          if (
            activeMoment.repechageTeamIds !== undefined &&
            activeMoment.repechageTeamIds.length > 0
          ) {
            const routeGeom = buildRepechageRouteGeometry(
              activeMoment.repechageTeamIds,
            );
            if (routeGeom !== null) {
              setDealStageLabel("3/3 · Route du repêché");
              setActiveRoute(routeGeom);
              setHighlightedMatchId(routeGeom.matchId);
              const routeDone = window.setTimeout(finishMoment, 3600);
              timers.push(routeDone);
              return;
            }
          }
          finishMoment();
        },
      });
      mainTimeline = tl;

      // Temps 1 : Distribution une par une des 8 Huitiemes depuis le centre (Flip)
      const flipTween = Flip.from(flipState, {
        duration: 0.6,
        ease: "power3.out",
        stagger: 0.13,
        scale: true,
        absolute: false,
        onStart: () => {
          for (let i = 0; i < r16Cards.length; i += 1) {
            const tid = window.setTimeout(() => {
              if (!cancelled) {
                audio.playCardDealTick(i);
              }
            }, i * 130);
            timers.push(tid);
          }
        },
      });

      tl.add(flipTween, 0.12);

      // Temps 2 : Apparition des tours suivants + trace DrawSVG
      tl.call(
        () => {
          if (!cancelled) {
            setShowDeckHub(false);
            setDealStageLabel("2/3 · Tracé de l'arbre");
          }
        },
        [],
        "+=0.05",
      );

      if (laterCards.length > 0) {
        tl.to(
          laterCards,
          {
            opacity: 1,
            y: 0,
            duration: 0.45,
            stagger: 0.08,
            ease: "power2.out",
            clearProps: "transform,opacity",
          },
          "<",
        );
      }

      if (paths.length > 0) {
        tl.to(
          paths,
          {
            drawSVG: "100%",
            duration: 0.85,
            stagger: 0.055,
            ease: "power2.inOut",
          },
          "-=0.15",
        );
      }

      return () => {
        cancelled = true;
        if (mainTimeline !== null) {
          mainTimeline.kill();
        }
        for (const t of timers) {
          window.clearTimeout(t);
        }
        r16Cards.forEach((card) => {
          gsap.set(card, { clearProps: "x,y,scale,rotation,zIndex" });
        });
        laterCards.forEach((card) => {
          gsap.set(card, { clearProps: "opacity,transform" });
        });
        audio.stopAll();
      };
    }

    // --- 2. M3_repechage_route : Trace lumineux du repeche jusqu'a son adversaire ---
    if (activeMoment.momentId === "M3_repechage_route") {
      measureConnectors();
      const routeGeom = buildRepechageRouteGeometry(
        activeMoment.repechageTeamIds,
      );
      if (routeGeom === null) {
        finishMoment();
        return;
      }

      setDealStageLabel("Route du repêché");
      setActiveRoute(routeGeom);
      setHighlightedMatchId(routeGeom.matchId);

      let holdMs = 3800;
      if (reduced) {
        holdMs = 1400;
      }
      const doneId = window.setTimeout(finishMoment, holdMs);
      timers.push(doneId);

      return () => {
        cancelled = true;
        for (const t of timers) {
          window.clearTimeout(t);
        }
        audio.stopAll();
      };
    }

    // --- 3. M3_match_advance : Carte du gagnant suit le trait (MotionPath) ---
    if (activeMoment.momentId === "M3_match_advance") {
      const advance = activeMoment.bracketAdvance;
      if (advance === undefined) {
        finishMoment();
        return;
      }

      measureConnectors();
      setDealStageLabel(`Qualification · ${advance.winnerName}`);
      setTravellerPayload(advance);
      setHighlightedMatchId(advance.matchId);
      setSecondaryHighlightId(advance.nextMatchId);

      if (reduced) {
        const doneId = window.setTimeout(finishMoment, 900);
        timers.push(doneId);
        return () => {
          cancelled = true;
          for (const t of timers) {
            window.clearTimeout(t);
          }
          audio.stopAll();
        };
      }

      // Attend le frame suivant pour que travellerRef soit monte dans le DOM
      const rafId = window.requestAnimationFrame(() => {
        if (cancelled) {
          return;
        }
        const svgEl = svgRef.current;
        const travellerEl = travellerRef.current;
        let pathEl: SVGPathElement | null = null;
        if (svgEl !== null) {
          pathEl = svgEl.querySelector<SVGPathElement>(
            `[data-connector-path="${advance.matchId}"]`,
          );
        }
        const srcEl = board.querySelector<HTMLElement>(
          `[data-match-card="${advance.matchId}"]`,
        );
        let dstSlotEl: HTMLElement | null = null;
        if (advance.nextMatchId !== null && advance.nextMatchSlot !== null) {
          dstSlotEl = board.querySelector<HTMLElement>(
            `[data-match-slot="${advance.nextMatchId}:${advance.nextMatchSlot}"]`,
          );
        }

        if (travellerEl === null || srcEl === null || dstSlotEl === null) {
          const fallbackTimer = window.setTimeout(finishMoment, 900);
          timers.push(fallbackTimer);
          return;
        }

        // Coordonnees exactes dans le repere du plateau (evite tout decalage SVG/CSS)
        const boardRect = board.getBoundingClientRect();
        const srcRect = srcEl.getBoundingClientRect();
        const dstRect = dstSlotEl.getBoundingClientRect();
        const x1 = srcRect.right - boardRect.left;
        const y1 = srcRect.top + srcRect.height * 0.5 - boardRect.top;
        const x2 = dstRect.left - boardRect.left;
        const y2 = dstRect.top + dstRect.height * 0.5 - boardRect.top;
        const midX = x1 + (x2 - x1) * 0.5;

        const tl = gsap.timeline({
          onComplete: () => {
            const tailTimer = window.setTimeout(finishMoment, 550);
            timers.push(tailTimer);
          },
        });
        mainTimeline = tl;

        tl.set(travellerEl, {
          x: x1,
          y: y1,
          xPercent: -50,
          yPercent: -50,
          opacity: 0,
          scale: 0.88,
        });

        if (pathEl !== null) {
          tl.fromTo(
            pathEl,
            { drawSVG: "0%", stroke: "#E8A628", strokeWidth: 3.5 },
            {
              drawSVG: "100%",
              duration: 0.6,
              ease: "power2.out",
            },
            0,
          );
        }

        tl.to(
          travellerEl,
          {
            opacity: 1,
            scale: 1,
            duration: 0.24,
            ease: "power2.out",
          },
          0.08,
        );
        tl.to(
          travellerEl,
          {
            duration: 1.35,
            ease: "power2.inOut",
            motionPath: {
              path: [
                { x: x1, y: y1 },
                { x: midX, y: y1 },
                { x: midX, y: y2 },
                { x: x2, y: y2 },
              ],
              curviness: 0.35,
              autoRotate: false,
            },
          },
          0.22,
        );
        tl.call(
          () => {
            audio.playWinnerAdvance();
          },
          [],
          1.45,
        );

        tl.fromTo(
          dstSlotEl,
          { backgroundColor: "rgba(232, 166, 40, 0.42)" },
          {
            backgroundColor: "rgba(45, 125, 78, 0.16)",
            duration: 0.75,
            ease: "power2.out",
            clearProps: "backgroundColor",
          },
          1.48,
        );

        tl.to(
          travellerEl,
          {
            opacity: 0,
            scale: 0.92,
            duration: 0.35,
            ease: "power2.in",
          },
          1.62,
        );
      });

      return () => {
        cancelled = true;
        window.cancelAnimationFrame(rafId);
        if (mainTimeline !== null) {
          mainTimeline.kill();
        }
        for (const t of timers) {
          window.clearTimeout(t);
        }
        audio.stopAll();
      };
    }
  }, [
    activeMoment,
    activeMomentId,
    props.soundEnabled,
    measureConnectors,
    buildRepechageRouteGeometry,
  ]);

  // Anime la carte volante du repeche qui s'emboite dans sa case + encart duel
  useEffect(() => {
    if (activeRoute === null) {
      return;
    }
    ensureGsapPlugins();
    if (prefersReducedMotion()) {
      return;
    }
    const routeSvgEl = routeSvgRef.current;
    const flyerEl = repechageSparkRef.current;
    const board = boardRef.current;
    if (routeSvgEl === null || board === null) {
      return;
    }
    const routePath = routeSvgEl.querySelector<SVGPathElement>(
      ".live-repechage-route-path",
    );
    const calloutEl = board.querySelector<HTMLElement>(
      ".live-repechage-duel-callout",
    );
    if (routePath === null) {
      return;
    }

    const audio = createMomentAudioSession(props.soundEnabled ?? false);
    const tl = gsap.timeline();

    if (calloutEl !== null) {
      gsap.set(calloutEl, { opacity: 0, scale: 0.94, y: 10 });
    }

    tl.fromTo(
      routePath,
      { drawSVG: "0%", opacity: 0.95 },
      { drawSVG: "100%", duration: 0.7, ease: "power2.out" },
      0,
    );

    if (flyerEl !== null) {
      tl.set(flyerEl, {
        x: activeRoute.startX,
        y: activeRoute.startY,
        xPercent: -50,
        yPercent: -50,
        opacity: 0,
        scale: 1.08,
      });
      tl.to(
        flyerEl,
        { opacity: 1, scale: 1, duration: 0.28, ease: "power2.out" },
        0,
      );
      tl.to(
        flyerEl,
        {
          duration: 1.05,
          ease: "power2.inOut",
          motionPath: {
            path: [
              { x: activeRoute.startX, y: activeRoute.startY },
              { x: activeRoute.ctrlX, y: activeRoute.ctrlY },
              { x: activeRoute.endX, y: activeRoute.endY },
            ],
            curviness: 1.1,
            autoRotate: false,
          },
        },
        0.25,
      );
      tl.call(
        () => {
          audio.playTiebreakerSting();
        },
        [],
        1.25,
      );
      tl.to(
        flyerEl,
        { opacity: 0, scale: 0.85, duration: 0.25, ease: "power2.in" },
        1.32,
      );
    }

    tl.to(routePath, { opacity: 0.25, duration: 0.4 }, 1.35);

    if (calloutEl !== null) {
      tl.to(
        calloutEl,
        {
          opacity: 1,
          scale: 1,
          y: 0,
          duration: 0.4,
          ease: "power3.out",
        },
        1.32,
      );
    }

    return () => {
      tl.kill();
      audio.stopAll();
    };
  }, [activeRoute, props.soundEnabled]);

  if (props.matches.length === 0) {
    return (
      <section className="live-empty-panel">
        <p>
          L&apos;arbre de phase finale apparaîtra dès la fin de la composition
          des poules.
        </p>
      </section>
    );
  }

  let resolvedPosterUrl = "/assets/affiche-soiree.jpg";
  if (
    props.posterUrl !== undefined &&
    props.posterUrl.trim().length > 0
  ) {
    resolvedPosterUrl = props.posterUrl.trim();
  }

  const finalMatch = props.matches.find((m) => m.node.phase === "final");
  let championPlayers: string | null = null;
  let championNick: string | null = null;
  let championScoreText: string | null = null;

  if (
    finalMatch !== undefined &&
    finalMatch.winnerTeamId !== null &&
    (finalMatch.status === "completed" || finalMatch.status === "forfeit")
  ) {
    if (finalMatch.winnerTeamId === finalMatch.node.teamAId) {
      championPlayers = finalMatch.teamAPlayers ?? finalMatch.teamAName;
      championNick = finalMatch.teamANickname ?? null;
      championScoreText = `${finalMatch.scoreTeamA} – ${finalMatch.scoreTeamB}`;
    } else if (finalMatch.winnerTeamId === finalMatch.node.teamBId) {
      championPlayers = finalMatch.teamBPlayers ?? finalMatch.teamBName;
      championNick = finalMatch.teamBNickname ?? null;
      championScoreText = `${finalMatch.scoreTeamB} – ${finalMatch.scoreTeamA}`;
    }
  }

  const queuedCount = props.queuedBracketCount ?? 0;

  return (
    <section
      className="live-view-section live-bracket-showcase"
      aria-label="Arbre vivant de la phase finale"
    >
      {/* Affiche de la soiree en fond contraste */}
      <div className="live-bracket-backdrop" aria-hidden="true">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={resolvedPosterUrl}
          alt=""
          className="live-bracket-poster-bg"
        />
        <div className="live-bracket-scrim" />
      </div>

      <div className="live-bracket-content">
        <div className="live-bracket-topstrip">
          <div className="live-bracket-topstrip-left">
            <SpadeSuitIcon size={15} className="suit-amber" />
            <span>
              Tableau vivant · Élimination directe
              {props.isDemoBracket === true && " (Démo 16 équipes)"}
            </span>
          </div>

          <div className="live-bracket-topstrip-actions">
            {dealStageLabel !== null && (
              <span className="live-bracket-stage-pill" role="status">
                {dealStageLabel}
              </span>
            )}

            {queuedCount > 0 && (
              <span className="live-bracket-queue-pill tabular-nums">
                File d&apos;avancement : +{queuedCount}
              </span>
            )}

            {props.onTriggerDeal !== undefined && (
              <button
                type="button"
                className="live-bracket-action-btn"
                onClick={props.onTriggerDeal}
                title="Distribuer l'arbre depuis le paquet central (touche B)"
              >
                Distribuer (B)
              </button>
            )}

            {props.onTriggerRepechageRoute !== undefined && (
              <button
                type="button"
                className="live-bracket-action-btn"
                onClick={props.onTriggerRepechageRoute}
                title="Afficher la route du repêché vers son adversaire (touche W)"
              >
                Route repêché (W)
              </button>
            )}

            {props.onSimulateMatchFinish !== undefined && (
              <button
                type="button"
                className="live-bracket-action-btn live-bracket-action-amber"
                onClick={props.onSimulateMatchFinish}
                title="Simuler une fin de match et l'avancement du vainqueur (touche M)"
              >
                Fin match (M)
              </button>
            )}

            {props.onSimulateBurstFinish !== undefined && (
              <button
                type="button"
                className="live-bracket-action-btn"
                onClick={props.onSimulateBurstFinish}
                title="Simuler 2 fins de match simultanées via la file MomentDirector"
              >
                2 fins simultanées
              </button>
            )}

            {props.onResetDemoBracket !== undefined &&
              props.isDemoBracket === true && (
                <button
                  type="button"
                  className="live-bracket-action-btn"
                  onClick={props.onResetDemoBracket}
                  title="Réinitialiser l'arbre démo"
                >
                  Réinit.
                </button>
              )}

            <span className="live-bracket-topstrip-badge">
              500 · 600 · 700 · 1000 PTS
            </span>
          </div>
        </div>

        {/* Bandeau compact supprime : remplace par l'encart duel explicite dans le tableau */}

        <div
          ref={boardRef}
          className="live-bracket-board live-bracket-board-living"
          style={{
            gridTemplateColumns: `repeat(${columnsWithMatches.length}, minmax(0, 1fr))`,
          }}
        >
          {/* Couche SVG dynamique : connecteurs DrawSVG + route du repeche */}
          {boardSize.width > 0 && boardSize.height > 0 && (
            <svg
              ref={svgRef}
              className="live-bracket-svg-layer"
              width={boardSize.width}
              height={boardSize.height}
              viewBox={`0 0 ${boardSize.width} ${boardSize.height}`}
              aria-hidden="true"
            >
              {connectors.map((conn) => {
                let strokeColor = "rgba(232, 166, 40, 0.34)";
                let strokeWidth = 2;
                if (conn.isWon) {
                  strokeColor = "#2D7D4E";
                  strokeWidth = 2.6;
                } else if (conn.isActive) {
                  strokeColor = "rgba(232, 166, 40, 0.72)";
                  strokeWidth = 2.2;
                }
                return (
                  <g key={`conn-${conn.matchId}`}>
                    <path
                      d={conn.d}
                      fill="none"
                      stroke="rgba(247, 242, 232, 0.1)"
                      strokeWidth={2}
                    />
                    <path
                      d={conn.d}
                      fill="none"
                      stroke={strokeColor}
                      strokeWidth={strokeWidth}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="live-bracket-connector-draw"
                      data-connector-path={conn.matchId}
                      data-won={String(conn.isWon)}
                    />
                  </g>
                );
              })}
            </svg>
          )}

          {/* Couche SVG dediee AU-DESSUS des cartes pour la trajectoire du repeche */}
          {boardSize.width > 0 &&
            boardSize.height > 0 &&
            activeRoute !== null && (
              <svg
                ref={routeSvgRef}
                className="live-bracket-route-svg-layer"
                width={boardSize.width}
                height={boardSize.height}
                viewBox={`0 0 ${boardSize.width} ${boardSize.height}`}
                aria-hidden="true"
              >
                <defs>
                  <marker
                    id="repechage-arrow"
                    viewBox="0 0 10 10"
                    refX="7"
                    refY="5"
                    markerWidth="6"
                    markerHeight="6"
                    orient="auto-start-reverse"
                  >
                    <path d="M 0 1 L 10 5 L 0 9 z" fill="#E8A628" />
                  </marker>
                </defs>
                <path
                  d={activeRoute.d}
                  fill="none"
                  stroke="#E8A628"
                  strokeWidth={3}
                  strokeDasharray="6 5"
                  strokeLinecap="round"
                  markerEnd="url(#repechage-arrow)"
                  className="live-repechage-route-path"
                />
              </svg>
            )}

          {/* Paquet central visible pendant la distribution */}
          {showDeckHub && (
            <div className="live-bracket-deck-hub" aria-hidden="true">
              <SpadeSuitIcon size={22} className="suit-amber" />
              <span>PAQUET · 8 HUITIÈMES</span>
            </div>
          )}

          {/* Carte volante du repeche qui s'emboite dans sa case */}
          {activeRoute !== null && (
            <div
              ref={repechageSparkRef}
              className="live-repechage-flyer-card"
              aria-hidden="true"
            >
              <span className="live-travelling-badge">
                DERNIER QUALIFIÉ
                {activeRoute.seedRepechage !== null &&
                  ` · #${activeRoute.seedRepechage}`}
              </span>
              <strong className="live-travelling-name">
                {activeRoute.repechageName}
              </strong>
            </div>
          )}

          {/* Encart duel explicite au centre de l'arbre a l'arrivee du repeche */}
          {activeRoute !== null && (
            <div className="live-repechage-duel-callout" role="status">
              <span className="live-repechage-callout-kicker">
                RÈGLE DU TABLEAU
                {activeRoute.seedOpponent !== null &&
                  activeRoute.seedRepechage !== null &&
                  ` · TÊTE #${activeRoute.seedOpponent} VS #${activeRoute.seedRepechage}`}
              </span>
              <div className="live-repechage-callout-row">
                <div className="live-repechage-callout-team" data-role="opponent">
                  <div className="live-repechage-callout-team-head">
                    {activeRoute.seedOpponent !== null && (
                      <span className="live-seed-tag tabular-nums">
                        #{activeRoute.seedOpponent}
                      </span>
                    )}
                    <strong>{activeRoute.opponentName}</strong>
                  </div>
                  <span className="live-repechage-callout-role">
                    Meilleur 1er des poules
                  </span>
                </div>
                <span className="live-repechage-callout-vs">VS</span>
                <div className="live-repechage-callout-team" data-role="repeche">
                  <div className="live-repechage-callout-team-head">
                    {activeRoute.seedRepechage !== null && (
                      <span className="live-seed-tag tabular-nums">
                        #{activeRoute.seedRepechage}
                      </span>
                    )}
                    <strong>{activeRoute.repechageName}</strong>
                  </div>
                  <span className="live-repechage-callout-role">
                    Repêché · Dernière tête de série
                  </span>
                </div>
              </div>
              <span className="live-repechage-callout-rule">
                Appariement officiel par classement (aucun tirage au sort)
                {activeRoute.tableNumber !== null &&
                  ` · Table ${activeRoute.tableNumber}`}
                {` · ${activeRoute.targetScore} pts`}
              </span>
            </div>
          )}

          {/* Carte volante MotionPath du gagnant vers le tour suivant */}
          {travellerPayload !== null && (
            <div
              ref={travellerRef}
              className="live-bracket-travelling-card"
              aria-hidden="true"
            >
              <span className="live-travelling-badge">QUALIFIÉS</span>
              <strong className="live-travelling-name">
                {travellerPayload.winnerName}
              </strong>
              <span className="live-travelling-score tabular-nums">
                {travellerPayload.scoreLabel}
              </span>
            </div>
          )}

          {columnsWithMatches.map((col) => {
            const isFinalCol = col.meta.phase === "final";
            const isFocusedCol =
              props.focusPhase !== undefined &&
              props.focusPhase !== null &&
              col.meta.phase === props.focusPhase;
            const isUnfocusedCol =
              props.focusPhase !== undefined &&
              props.focusPhase !== null &&
              col.meta.phase !== props.focusPhase;
            const pairs = groupMatchesIntoPairs(col.matches);

            return (
              <div
                key={col.meta.phase}
                className="live-bracket-col"
                data-final={String(isFinalCol)}
                data-focused={String(isFocusedCol)}
                data-unfocused={String(isUnfocusedCol)}
              >
                <header className="live-bracket-col-head">
                  <div className="live-bracket-col-title-row">
                    {isFinalCol && (
                      <TrophyIcon size={17} className="suit-amber" />
                    )}
                    <h2 className="live-bracket-col-title">{col.meta.label}</h2>
                  </div>
                  <span className="live-bracket-target tabular-nums">
                    {col.meta.targetLabel}
                  </span>
                </header>

                <div className="live-bracket-slots">
                  {pairs.map((pair, pairIdx) => (
                    <div
                      key={`${col.meta.phase}-pair-${pairIdx}`}
                      className="live-bracket-pair"
                      data-fork="false"
                      data-stem="false"
                    >
                      {pair.map((match) => {
                        const isCompleted =
                          match.status === "completed" ||
                          match.status === "forfeit";
                        const isTeamAWinner =
                          match.winnerTeamId !== null &&
                          match.winnerTeamId === match.node.teamAId;
                        const isTeamBWinner =
                          match.winnerTeamId !== null &&
                          match.winnerTeamId === match.node.teamBId;
                        const isTeamALoser = isCompleted && isTeamBWinner;
                        const isTeamBLoser = isCompleted && isTeamAWinner;

                        const progress = computeMatchProgress(match);

                        const teamAPrimary =
                          match.teamAPlayers ?? match.teamAName;
                        const teamANick = match.teamANickname ?? null;
                        const teamBPrimary =
                          match.teamBPlayers ?? match.teamBName;
                        const teamBNick = match.teamBNickname ?? null;

                        const isTeamARepechage =
                          repechageMatchup !== null &&
                          repechageMatchup.matchId === match.node.tempId &&
                          repechageMatchup.repechageSide === "a";
                        const isTeamBRepechage =
                          repechageMatchup !== null &&
                          repechageMatchup.matchId === match.node.tempId &&
                          repechageMatchup.repechageSide === "b";

                        const isHighlighted =
                          highlightedMatchId === match.node.tempId ||
                          secondaryHighlightId === match.node.tempId;
                        const isDimmedBySpotlight =
                          highlightedMatchId !== null && !isHighlighted;

                        let tableMetaText = `Cible ${match.node.targetScore} pts`;
                        if (match.node.tableNumber !== null) {
                          tableMetaText = `Table ${match.node.tableNumber} · ${match.node.targetScore} pts`;
                        }

                        let statusTag = "";
                        let statusAttr: string = match.status;
                        if (progress.isAnyMatchPoint) {
                          statusTag = "BALLE DE MATCH";
                          statusAttr = "match_point";
                        } else if (match.status === "in_progress") {
                          statusTag = "EN JEU";
                        } else if (isCompleted) {
                          statusTag = "VALIDÉ";
                        }

                        const showProgressBars =
                          match.status === "in_progress" || isCompleted;

                        return (
                          <div
                            key={match.node.tempId}
                            className="live-bracket-match-wrap"
                          >
                            <article
                              className="live-bracket-card"
                              data-match-card={match.node.tempId}
                              data-phase={match.node.phase}
                              data-final={String(isFinalCol)}
                              data-status={match.status}
                              data-match-point={String(progress.isAnyMatchPoint)}
                              data-highlighted={String(isHighlighted)}
                              data-dimmed={String(isDimmedBySpotlight)}
                            >
                              <div className="live-bracket-card-meta">
                                <span className="tabular-nums">
                                  {tableMetaText}
                                </span>
                                {statusTag.length > 0 && (
                                  <span
                                    className="live-bracket-status-chip"
                                    data-status={statusAttr}
                                  >
                                    {statusTag}
                                  </span>
                                )}
                              </div>

                              {/* Equipe A */}
                              <div
                                className="live-bracket-team-line"
                                data-match-slot={`${match.node.tempId}:team_a`}
                                data-winner={String(isTeamAWinner)}
                                data-loser={String(isTeamALoser)}
                                data-match-point={String(progress.isMatchPointA)}
                                data-repechage={String(isTeamARepechage)}
                              >
                                <div className="live-bracket-team-label">
                                  {match.node.seedA !== null && (
                                    <span className="live-seed-tag tabular-nums">
                                      #{match.node.seedA}
                                    </span>
                                  )}
                                  <div className="live-bracket-team-stack">
                                    <span className="live-bracket-team-name">
                                      {teamAPrimary}
                                    </span>
                                    <div className="live-bracket-team-subrow">
                                      {teamANick !== null && (
                                        <span className="live-bracket-team-nick">
                                          {teamANick}
                                        </span>
                                      )}
                                      {isTeamARepechage && (
                                        <span className="live-repechage-mini-tag">
                                          REPÊCHÉ
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </div>
                                <div className="live-bracket-score-wrap">
                                  {isTeamAWinner && (
                                    <CheckIcon
                                      size={13}
                                      className="live-winner-check"
                                    />
                                  )}
                                  <span className="live-bracket-team-score tabular-nums">
                                    {formatScoreCell(match, "a")}
                                  </span>
                                </div>
                              </div>

                              {showProgressBars && (
                                <div
                                  className="live-bracket-progress-track"
                                  aria-hidden="true"
                                >
                                  <div
                                    className="live-bracket-progress-fill"
                                    data-winner={String(isTeamAWinner)}
                                    data-loser={String(isTeamALoser)}
                                    data-match-point={String(
                                      progress.isMatchPointA,
                                    )}
                                    style={{
                                      transform: `scaleX(${progress.ratioA.toFixed(3)})`,
                                    }}
                                  />
                                </div>
                              )}

                              {/* Equipe B */}
                              <div
                                className="live-bracket-team-line"
                                data-match-slot={`${match.node.tempId}:team_b`}
                                data-winner={String(isTeamBWinner)}
                                data-loser={String(isTeamBLoser)}
                                data-match-point={String(progress.isMatchPointB)}
                                data-repechage={String(isTeamBRepechage)}
                              >
                                <div className="live-bracket-team-label">
                                  {match.node.seedB !== null && (
                                    <span className="live-seed-tag tabular-nums">
                                      #{match.node.seedB}
                                    </span>
                                  )}
                                  <div className="live-bracket-team-stack">
                                    <span className="live-bracket-team-name">
                                      {teamBPrimary}
                                    </span>
                                    <div className="live-bracket-team-subrow">
                                      {teamBNick !== null && (
                                        <span className="live-bracket-team-nick">
                                          {teamBNick}
                                        </span>
                                      )}
                                      {isTeamBRepechage && (
                                        <span className="live-repechage-mini-tag">
                                          REPÊCHÉ
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </div>
                                <div className="live-bracket-score-wrap">
                                  {isTeamBWinner && (
                                    <CheckIcon
                                      size={13}
                                      className="live-winner-check"
                                    />
                                  )}
                                  <span className="live-bracket-team-score tabular-nums">
                                    {formatScoreCell(match, "b")}
                                  </span>
                                </div>
                              </div>

                              {showProgressBars && (
                                <div
                                  className="live-bracket-progress-track"
                                  aria-hidden="true"
                                >
                                  <div
                                    className="live-bracket-progress-fill"
                                    data-winner={String(isTeamBWinner)}
                                    data-loser={String(isTeamBLoser)}
                                    data-match-point={String(
                                      progress.isMatchPointB,
                                    )}
                                    style={{
                                      transform: `scaleX(${progress.ratioB.toFixed(3)})`,
                                    }}
                                  />
                                </div>
                              )}
                            </article>

                            {isFinalCol && championPlayers !== null && (
                              <div className="live-champion-banner">
                                {props.winnerPhotoUrl !== undefined && (
                                  /* eslint-disable-next-line @next/next/no-img-element */
                                  <img
                                    src={props.winnerPhotoUrl}
                                    alt="Photo des vainqueurs Coinch'Eirb"
                                    className="live-champion-photo"
                                  />
                                )}
                                <span className="live-champion-eyebrow">
                                  <TrophyIcon size={14} />
                                  <span>Vainqueurs de la soirée</span>
                                </span>
                                <strong className="live-champion-players">
                                  {championPlayers}
                                </strong>
                                {championNick !== null && (
                                  <span className="live-champion-nick">
                                    {championNick}
                                  </span>
                                )}
                                {championScoreText !== null && (
                                  <span className="live-champion-score tabular-nums">
                                    Finale · {championScoreText}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
