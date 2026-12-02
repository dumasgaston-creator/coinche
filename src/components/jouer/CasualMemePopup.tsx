"use client";

import { useEffect } from "react";
import type { CommunityMemeItem } from "@/lib/memes/meme-bank";

export type CasualMemeEventKind =
  | "start"
  | "coinche"
  | "surcoinche"
  | "capot"
  | "generale"
  | "finish_win"
  | "finish_lose";

export interface CasualMemePopupPayload {
  id: string;
  eventKind: CasualMemeEventKind;
  headline: string;
  subtitle: string;
  meme: CommunityMemeItem;
}

interface CasualMemePopupProps {
  payload: CasualMemePopupPayload | null;
  onSkip: () => void;
  onDisableForever: () => void;
}

const AUTO_DISMISS_MS = 4500;

/**
 * Pop-up de meme valide par l'admin + son, reserve EXCLUSIVEMENT aux parties libres BAR (/jouer).
 * Jamais affiche en mode tournoi sur telephone (ou les memes s'affichent sur /live).
 * Inclut un bouton Skip instantane et un bouton opt-out « Ne plus afficher les memes ».
 */
export function CasualMemePopup(props: CasualMemePopupProps) {
  const { payload, onSkip, onDisableForever } = props;

  useEffect(() => {
    if (payload === null) {
      return;
    }
    const timer = window.setTimeout(() => {
      onSkip();
    }, AUTO_DISMISS_MS);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onSkip();
      }
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [payload, onSkip]);

  if (payload === null) {
    return null;
  }

  let badgeBg = "#E8A628";
  let badgeColor = "#161210";
  if (
    payload.eventKind === "surcoinche" ||
    payload.eventKind === "finish_lose"
  ) {
    badgeBg = "#C8342B";
    badgeColor = "#FFFDF8";
  } else if (
    payload.eventKind === "finish_win" ||
    payload.eventKind === "capot" ||
    payload.eventKind === "generale"
  ) {
    badgeBg = "#2D7D4E";
    badgeColor = "#FFFDF8";
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={payload.headline}
      onClick={onSkip}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 140,
        backgroundColor: "rgba(22, 18, 16, 0.78)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "16px",
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "100%",
          maxWidth: "370px",
          backgroundColor: "#161210",
          color: "#F7F2E8",
          borderRadius: "20px",
          border: `2px solid ${badgeBg}`,
          overflow: "hidden",
          display: "flex",
          flexDirection: "column",
        }}
      >
        <div
          style={{
            padding: "12px 14px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "8px",
            borderBottom: "1px solid rgba(255, 253, 248, 0.1)",
          }}
        >
          <div style={{ minWidth: 0 }}>
            <span
              className="font-display"
              style={{
                display: "inline-block",
                padding: "2px 9px",
                borderRadius: "999px",
                backgroundColor: badgeBg,
                color: badgeColor,
                fontSize: "12.5px",
                fontWeight: 800,
                letterSpacing: "0.05em",
                textTransform: "uppercase",
              }}
            >
              {payload.headline}
            </span>
            <div
              style={{
                marginTop: "3px",
                fontSize: "12.5px",
                color: "#D5C7B8",
                fontWeight: 600,
              }}
            >
              {payload.subtitle}
            </div>
          </div>

          <button
            type="button"
            onClick={onSkip}
            style={{
              minHeight: "34px",
              padding: "0 14px",
              borderRadius: "999px",
              border: "1px solid rgba(247, 242, 232, 0.35)",
              backgroundColor: "rgba(255, 253, 248, 0.14)",
              color: "#FFFDF8",
              fontFamily: "var(--font-display)",
              fontSize: "14px",
              fontWeight: 800,
              letterSpacing: "0.04em",
              textTransform: "uppercase",
              cursor: "pointer",
              flexShrink: 0,
            }}
          >
            Skip →
          </button>
        </div>

        <div
          style={{
            position: "relative",
            width: "100%",
            maxHeight: "290px",
            backgroundColor: "#221B17",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            overflow: "hidden",
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={payload.meme.imageUrl}
            alt={payload.meme.caption}
            style={{
              width: "100%",
              maxHeight: "290px",
              objectFit: "contain",
              display: "block",
            }}
          />
        </div>

        <div
          style={{
            padding: "12px 14px",
            display: "flex",
            flexDirection: "column",
            gap: "10px",
          }}
        >
          <div>
            <div
              style={{
                fontSize: "14px",
                fontWeight: 700,
                color: "#FFFDF8",
                lineHeight: 1.3,
              }}
            >
              {payload.meme.caption}
            </div>
            <div
              style={{
                marginTop: "2px",
                fontSize: "11px",
                color: "#B5A89A",
              }}
            >
              Mème validé · par {payload.meme.authorName}
            </div>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "8px",
              flexWrap: "wrap",
              paddingTop: "8px",
              borderTop: "1px solid rgba(255, 253, 248, 0.1)",
            }}
          >
            <button
              type="button"
              onClick={onDisableForever}
              style={{
                padding: "6px 10px",
                borderRadius: "8px",
                border: "1px solid rgba(255, 253, 248, 0.16)",
                backgroundColor: "transparent",
                color: "#B5A89A",
                fontSize: "11.5px",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Ne plus afficher les mèmes
            </button>

            <button
              type="button"
              className="btn btn-sm btn-primary"
              style={{ borderRadius: "10px", minHeight: "34px" }}
              onClick={onSkip}
            >
              Continuer
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
