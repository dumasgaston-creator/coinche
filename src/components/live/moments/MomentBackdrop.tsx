"use client";

import { useEffect, useRef } from "react";
import { gsap, prefersReducedMotion } from "@/components/live/gsap-plugins";

export type MomentBackdropVariant = "verdict" | "semifinals" | "final";

interface MomentBackdropProps {
  variant: MomentBackdropVariant;
}

// Fond d'ambiance 100% vectoriel + GSAP (0 video externe, palette #161210 / #E8A628 / #A64622)
export function MomentBackdrop(props: MomentBackdropProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (root === null || prefersReducedMotion()) {
      return;
    }

    const cards = Array.from(
      root.querySelectorAll<HTMLElement>(".moment-bg-card"),
    );
    const rays = Array.from(
      root.querySelectorAll<HTMLElement>(".moment-bg-beam"),
    );

    const tl = gsap.timeline({ repeat: -1, yoyo: true });

    if (cards.length > 0) {
      tl.to(
        cards,
        {
          y: -14,
          rotation: "+=4",
          duration: 3.4,
          stagger: 0.35,
          ease: "sine.inOut",
        },
        0,
      );
    }

    if (rays.length > 0) {
      tl.to(
        rays,
        {
          opacity: 0.42,
          scale: 1.06,
          duration: 4.2,
          stagger: 0.6,
          ease: "sine.inOut",
        },
        0,
      );
    }

    return () => {
      tl.kill();
    };
  }, [props.variant]);

  const suits = ["♠", "♥", "♦", "♣"];

  return (
    <div
      ref={rootRef}
      className="moment-backdrop"
      data-variant={props.variant}
      aria-hidden="true"
    >
      <div className="moment-bg-beam moment-bg-beam-a" />
      <div className="moment-bg-beam moment-bg-beam-b" />

      {props.variant === "verdict" && (
        <div className="moment-bg-cards-sweep">
          {[0, 1, 2, 3, 4].map((idx) => (
            <div
              key={`verdict-card-${idx}`}
              className="moment-bg-card"
              style={{
                left: `${10 + idx * 19}%`,
                top: `${16 + (idx % 2) * 48}%`,
                transform: `rotate(${-14 + idx * 7}deg)`,
              }}
            >
              <span className="moment-bg-card-suit">
                {suits[idx % suits.length]}
              </span>
            </div>
          ))}
        </div>
      )}

      {props.variant === "semifinals" && (
        <div className="moment-bg-four-aces">
          {suits.map((suit, idx) => (
            <div
              key={`ace-${idx}`}
              className="moment-bg-card moment-bg-ace"
              data-red={String(suit === "♥" || suit === "♦")}
              style={{
                left: `${18 + idx * 20}%`,
                top: `${18 + (idx % 2) * 8}%`,
                transform: `rotate(${-10 + idx * 6.5}deg)`,
              }}
            >
              <span className="moment-bg-ace-rank">A</span>
              <span className="moment-bg-card-suit">{suit}</span>
            </div>
          ))}
        </div>
      )}

      {props.variant === "final" && (
        <div className="moment-bg-final-aura">
          <div className="moment-bg-ring moment-bg-ring-outer" />
          <div className="moment-bg-ring moment-bg-ring-inner" />
        </div>
      )}
    </div>
  );
}
