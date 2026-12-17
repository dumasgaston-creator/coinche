"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { ArrowRightIcon, TrophyIcon, XIcon } from "@/components/icons/Icons";

const SHEET_URL =
  "https://docs.google.com/spreadsheets/d/15ZlrpkT3xpl_du2iNl9OAbVMdKx0oFZgZUzgcp6bpxs/edit?usp=drivesdk";
const DISMISS_SESSION_KEY = "coincheirb-santa-coinche-popup-closed";
const TARGET_HOUR = 16;
const TARGET_MINUTE = 0;

interface CountdownParts {
  hours: string;
  minutes: string;
  seconds: string;
  remainingMs: number;
}

function padTwo(value: number): string {
  if (value < 10) {
    return `0${value}`;
  }
  return String(value);
}

// Calcule le temps restant avant 16h00 aujourd'hui
function computeCountdown(nowMs: number): CountdownParts {
  const target = new Date(nowMs);
  target.setHours(TARGET_HOUR, TARGET_MINUTE, 0, 0);
  const diff = target.getTime() - nowMs;

  if (diff <= 0) {
    return {
      hours: "00",
      minutes: "00",
      seconds: "00",
      remainingMs: 0,
    };
  }

  const totalSec = Math.floor(diff / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;

  return {
    hours: padTwo(h),
    minutes: padTwo(m),
    seconds: padTwo(s),
    remainingMs: diff,
  };
}

export function TournamentOpeningPopup() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [countdown, setCountdown] = useState<CountdownParts | null>(null);

  useEffect(() => {
    // On ne bloque pas le videoproj ni le dashboard admin
    if (pathname.startsWith("/live") || pathname.startsWith("/admin")) {
      setOpen(false);
      return;
    }

    let alreadyClosed = false;
    try {
      if (window.sessionStorage.getItem(DISMISS_SESSION_KEY) === "1") {
        alreadyClosed = true;
      }
    } catch {
      alreadyClosed = false;
    }

    if (alreadyClosed) {
      return;
    }

    const initial = computeCountdown(Date.now());
    setCountdown(initial);

    // Une fois 16h passe, plus besoin d'afficher le pop-up d'inscription
    if (initial.remainingMs <= 0) {
      return;
    }

    setOpen(true);

    const timer = window.setInterval(() => {
      const next = computeCountdown(Date.now());
      setCountdown(next);
      if (next.remainingMs <= 0) {
        setOpen(false);
        window.clearInterval(timer);
      }
    }, 1000);

    return () => {
      window.clearInterval(timer);
    };
  }, [pathname]);

  function handleClose() {
    setOpen(false);
    try {
      window.sessionStorage.setItem(DISMISS_SESSION_KEY, "1");
    } catch {
      // Ignore
    }
  }

  if (!open || countdown === null) {
    return null;
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="santa-coinche-popup-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          handleClose();
        }
      }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 95,
        backgroundColor: "rgba(22, 18, 16, 0.78)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "16px",
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: "420px",
          backgroundColor: "var(--bg-surface, #FFFDF8)",
          color: "var(--text-primary, #161210)",
          border: "2px solid #E8A628",
          borderRadius: "16px",
          padding: "22px 20px",
          position: "relative",
        }}
      >
        <button
          type="button"
          onClick={handleClose}
          aria-label="Fermer la fenêtre"
          style={{
            position: "absolute",
            top: "12px",
            right: "12px",
            width: "34px",
            height: "34px",
            borderRadius: "999px",
            border: "1px solid var(--border-subtle, rgba(22,18,16,0.14))",
            backgroundColor: "transparent",
            color: "var(--text-secondary, #5C4E44)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            cursor: "pointer",
          }}
        >
          <XIcon size={18} />
        </button>

        <div
          style={{
            display: "flex",
            gap: "14px",
            alignItems: "center",
            marginBottom: "14px",
            paddingRight: "28px",
          }}
        >
          <img
            src="/assets/affiche-soiree.jpg"
            alt="Affiche officielle du tournoi Santa Coinche"
            style={{
              width: "72px",
              height: "102px",
              objectFit: "cover",
              borderRadius: "10px",
              border: "1px solid rgba(232, 166, 40, 0.5)",
              flexShrink: 0,
            }}
          />
          <div>
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "4px 10px",
                borderRadius: "999px",
                backgroundColor: "rgba(232, 166, 40, 0.16)",
                color: "#A64622",
                fontSize: "11px",
                fontWeight: 700,
                letterSpacing: "0.04em",
                textTransform: "uppercase",
                marginBottom: "8px",
              }}
            >
              <TrophyIcon size={13} />
              <span>Santa Coinche · 16h00</span>
            </div>

            <h2
              id="santa-coinche-popup-title"
              style={{
                fontFamily: "var(--font-display, 'Barlow Condensed', sans-serif)",
                fontSize: "26px",
                fontWeight: 800,
                lineHeight: 1.05,
                margin: "0 0 6px 0",
                textTransform: "uppercase",
                letterSpacing: "0.01em",
              }}
            >
              Tournoi de coinche à 16h
            </h2>

            <p
              style={{
                margin: 0,
                fontSize: "13px",
                lineHeight: 1.4,
                color: "var(--text-secondary, #5C4E44)",
              }}
            >
              Inscris-toi sur le Google Sheet avant qu&apos;il commence, il te reste :
            </p>
          </div>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
            gap: "8px",
            marginBottom: "18px",
          }}
        >
          <div
            style={{
              backgroundColor: "#161210",
              color: "#F7F2E8",
              borderRadius: "10px",
              padding: "10px 6px",
              textAlign: "center",
              border: "1px solid rgba(232, 166, 40, 0.35)",
            }}
          >
            <div
              style={{
                fontFamily: "var(--font-display, 'Barlow Condensed', sans-serif)",
                fontSize: "34px",
                fontWeight: 800,
                lineHeight: 1,
                fontVariantNumeric: "tabular-nums",
                color: "#E8A628",
              }}
            >
              {countdown.hours}
            </div>
            <div
              style={{
                fontSize: "11px",
                textTransform: "uppercase",
                letterSpacing: "0.06em",
                marginTop: "4px",
                opacity: 0.8,
              }}
            >
              Heures
            </div>
          </div>

          <div
            style={{
              backgroundColor: "#161210",
              color: "#F7F2E8",
              borderRadius: "10px",
              padding: "10px 6px",
              textAlign: "center",
              border: "1px solid rgba(232, 166, 40, 0.35)",
            }}
          >
            <div
              style={{
                fontFamily: "var(--font-display, 'Barlow Condensed', sans-serif)",
                fontSize: "34px",
                fontWeight: 800,
                lineHeight: 1,
                fontVariantNumeric: "tabular-nums",
                color: "#E8A628",
              }}
            >
              {countdown.minutes}
            </div>
            <div
              style={{
                fontSize: "11px",
                textTransform: "uppercase",
                letterSpacing: "0.06em",
                marginTop: "4px",
                opacity: 0.8,
              }}
            >
              Minutes
            </div>
          </div>

          <div
            style={{
              backgroundColor: "#161210",
              color: "#F7F2E8",
              borderRadius: "10px",
              padding: "10px 6px",
              textAlign: "center",
              border: "1px solid rgba(232, 166, 40, 0.35)",
            }}
          >
            <div
              style={{
                fontFamily: "var(--font-display, 'Barlow Condensed', sans-serif)",
                fontSize: "34px",
                fontWeight: 800,
                lineHeight: 1,
                fontVariantNumeric: "tabular-nums",
                color: "#E8A628",
              }}
            >
              {countdown.seconds}
            </div>
            <div
              style={{
                fontSize: "11px",
                textTransform: "uppercase",
                letterSpacing: "0.06em",
                marginTop: "4px",
                opacity: 0.8,
              }}
            >
              Secondes
            </div>
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
          <a
            href={SHEET_URL}
            target="_blank"
            rel="noopener noreferrer"
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "8px",
              width: "100%",
              padding: "12px 16px",
              borderRadius: "10px",
              backgroundColor: "#E8A628",
              color: "#161210",
              fontWeight: 700,
              fontSize: "15px",
              textDecoration: "none",
            }}
          >
            <span>S&apos;inscrire sur le Google Sheet</span>
            <ArrowRightIcon size={17} />
          </a>

          <button
            type="button"
            onClick={handleClose}
            style={{
              width: "100%",
              padding: "10px 14px",
              borderRadius: "10px",
              border: "1px solid var(--border-subtle, rgba(22,18,16,0.16))",
              backgroundColor: "transparent",
              color: "var(--text-secondary, #5C4E44)",
              fontWeight: 600,
              fontSize: "14px",
              cursor: "pointer",
            }}
          >
            Je suis déjà inscrit · Fermer
          </button>
        </div>
      </div>
    </div>
  );
}
