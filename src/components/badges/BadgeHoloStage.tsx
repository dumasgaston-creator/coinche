"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import gsap from "gsap";
import type { BadgeDefinition } from "@/lib/badges/badges-catalog";
import { BadgeArtwork } from "@/components/badges/BadgeArtwork";
import { prefersReducedMotion } from "@/components/live/gsap-plugins";

export interface BadgeHoloStageProps {
  badge: BadgeDefinition;
  size?: number;
  locked?: boolean;
  emptyCreatorSlot?: boolean;
  // Rejoue l'animation "Slam Legendaire" quand la cle s'incremente
  slamTrigger?: number;
}

const SPARK_ANGLES: readonly { deg: number; dist: number; scale: number; color: string }[] = [
  { deg: 15, dist: 92, scale: 1.0, color: "#E8A628" },
  { deg: 58, dist: 104, scale: 0.78, color: "#FFF0B3" },
  { deg: 105, dist: 96, scale: 1.1, color: "#A64622" },
  { deg: 148, dist: 102, scale: 0.85, color: "#E8A628" },
  { deg: 195, dist: 90, scale: 0.95, color: "#FFF0B3" },
  { deg: 238, dist: 108, scale: 0.75, color: "#E8A628" },
  { deg: 288, dist: 96, scale: 1.05, color: "#A64622" },
  { deg: 332, dist: 100, scale: 0.82, color: "#FFF0B3" },
];

// Scene 3D interactive facon Clash Royale : tilt au doigt/souris, reflet metallique, slam GSAP & etincelles
export function BadgeHoloStage(props: BadgeHoloStageProps) {
  const px = props.size ?? 164;
  const locked = props.locked === true;
  const isEmptySlot = props.emptyCreatorSlot === true;
  const trigger = props.slamTrigger ?? 0;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const badgeBodyRef = useRef<HTMLDivElement | null>(null);
  const glareRef = useRef<HTMLDivElement | null>(null);
  const raysRef = useRef<HTMLDivElement | null>(null);
  const flashRef = useRef<HTMLDivElement | null>(null);
  const sparksRef = useRef<HTMLDivElement | null>(null);

  const [tilt, setTilt] = useState<{ rx: number; ry: number; gx: number; gy: number; active: boolean }>({
    rx: 0,
    ry: 0,
    gx: 50,
    gy: 50,
    active: false,
  });

  // Animation d'entree / "Slam" a l'ouverture ou au replay
  useEffect(() => {
    if (prefersReducedMotion()) {
      return;
    }
    const ctx = gsap.context(() => {
      const tl = gsap.timeline();

      // Jamais scale(0) -> depart realiste 0.82 + impact spring
      if (badgeBodyRef.current !== null) {
        gsap.set(badgeBodyRef.current, { scale: 0.8, y: -18, opacity: 0, rotate: -6 });
        tl.to(
          badgeBodyRef.current,
          {
            scale: 1,
            y: 0,
            opacity: 1,
            rotate: 0,
            duration: 0.62,
            ease: "back.out(1.65)",
          },
          0.04,
        );
      }

      if (flashRef.current !== null && !locked && !isEmptySlot) {
        gsap.set(flashRef.current, { scale: 0.72, opacity: 0.85 });
        tl.to(
          flashRef.current,
          { scale: 1.45, opacity: 0, duration: 0.58, ease: "power3.out" },
          0.06,
        );
      }

      if (sparksRef.current !== null && !locked && !isEmptySlot) {
        const sparkEls = sparksRef.current.querySelectorAll<HTMLElement>("[data-holo-spark]");
        sparkEls.forEach((el, idx) => {
          const cfg = SPARK_ANGLES[idx];
          if (cfg === undefined) {
            return;
          }
          const rad = (cfg.deg * Math.PI) / 180;
          const tx = Math.round(Math.cos(rad) * cfg.dist);
          const ty = Math.round(Math.sin(rad) * cfg.dist);
          gsap.set(el, { x: 0, y: 0, scale: 0.6, opacity: 1, rotate: 0 });
          tl.to(
            el,
            {
              x: tx,
              y: ty,
              scale: cfg.scale,
              rotate: 120,
              opacity: 0,
              duration: 0.72,
              ease: "power3.out",
            },
            0.08 + idx * 0.015,
          );
        });
      }

      if (raysRef.current !== null && !locked && !isEmptySlot) {
        gsap.to(raysRef.current, {
          rotate: 360,
          duration: 18,
          repeat: -1,
          ease: "none",
        });
      }
    }, containerRef);

    return () => {
      ctx.revert();
    };
  }, [props.badge.id, locked, isEmptySlot, trigger]);

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    if (prefersReducedMotion()) {
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      return;
    }
    const nx = (event.clientX - rect.left) / rect.width;
    const ny = (event.clientY - rect.top) / rect.height;
    const clampedX = Math.max(0, Math.min(1, nx));
    const clampedY = Math.max(0, Math.min(1, ny));
    const ry = (clampedX - 0.5) * 26;
    const rx = (0.5 - clampedY) * 26;
    setTilt({
      rx,
      ry,
      gx: Math.round(clampedX * 100),
      gy: Math.round(clampedY * 100),
      active: true,
    });
  }

  function handlePointerLeave() {
    setTilt({ rx: 0, ry: 0, gx: 50, gy: 50, active: false });
  }

  let cardTransition = "transform 420ms cubic-bezier(0.23, 1, 0.32, 1)";
  if (tilt.active) {
    cardTransition = "transform 60ms linear";
  }

  let glareOpacity = 0;
  if (tilt.active && !locked && !isEmptySlot) {
    glareOpacity = 0.58;
  }

  const rarityGlow = props.badge.rarity;

  return (
    <div
      ref={containerRef}
      className="badge-holo-stage"
      data-rarity={rarityGlow}
      data-locked={String(locked || isEmptySlot)}
      onPointerMove={handlePointerMove}
      onPointerDown={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      onPointerUp={handlePointerLeave}
      onPointerCancel={handlePointerLeave}
    >
      {/* Rayons dores tournants en fond */}
      {!locked && !isEmptySlot && (
        <div ref={raysRef} className="badge-holo-rays" aria-hidden="true" />
      )}

      {/* Onde de choc ambre au slam */}
      <div ref={flashRef} className="badge-holo-flash" aria-hidden="true" />

      {/* Etincelles geometriques vectorielles */}
      <div ref={sparksRef} className="badge-holo-sparks" aria-hidden="true">
        {SPARK_ANGLES.map((sp, i) => (
          <span
            key={i}
            data-holo-spark={i}
            className="badge-holo-spark-dot"
            style={{ backgroundColor: sp.color }}
          />
        ))}
      </div>

      {/* Corps 3D inclinable au doigt / a la souris */}
      <div
        ref={badgeBodyRef}
        className="badge-holo-card-3d"
        style={{
          transform: `perspective(680px) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
          transition: cardTransition,
        }}
      >
        <BadgeArtwork
          badge={props.badge}
          size={px}
          locked={locked}
          emptyCreatorSlot={isEmptySlot}
        />

        {/* Reflet metallique speculaire dynamique */}
        <div
          ref={glareRef}
          className="badge-holo-glare"
          aria-hidden="true"
          style={{
            opacity: glareOpacity,
            transform: `translate3d(${(tilt.gx - 50) * 0.7}%, ${(tilt.gy - 50) * 0.7}%, 0)`,
          }}
        />
      </div>
    </div>
  );
}
