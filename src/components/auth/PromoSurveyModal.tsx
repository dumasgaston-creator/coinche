"use client";

import { useEffect, useState } from "react";
import { useClubAccount } from "@/lib/auth/use-club-account";
import { resolveCanonicalPlayerName } from "@/lib/casual/player-aliases";
import type { PlayerPromoLevel } from "@/lib/casual/season-persistence";
import {
  refreshCasualSyncNow,
  useCasualGamesStore,
} from "@/lib/casual/use-casual-store";
import { normalizeComparisonKey } from "@/lib/security/sanitize";
import { XIcon } from "@/components/icons/Icons";

const DISMISS_SESSION_KEY = "coincheirb-promo-survey-dismissed";

const PROMO_OPTIONS: readonly { value: PlayerPromoLevel; label: string; sub: string }[] = [
  { value: "1A", label: "1A", sub: "Première année" },
  { value: "2A", label: "2A", sub: "Deuxième année" },
  { value: "3A+", label: "3A / Alumni", sub: "Troisième année ou +"},
];

// Modale neutre pr connaitre la promo sans mentionner les distinctions d'anciennete
export function PromoSurveyModal() {
  const { account } = useClubAccount();
  const { playerAliases, playerPromos, hydrated } = useCasualGamesStore();
  const [dismissed, setDismissed] = useState<boolean>(false);
  const [busyValue, setBusyValue] = useState<PlayerPromoLevel | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [localSavedKey, setLocalSavedKey] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    try {
      if (window.sessionStorage.getItem(DISMISS_SESSION_KEY) === "1") {
        setDismissed(true);
      }
    } catch {
      // Ignore
    }
  }, []);

  if (!hydrated || account === null || dismissed) {
    return null;
  }

  const rawKey = normalizeComparisonKey(account.pseudo);
  const canonKey = normalizeComparisonKey(
    resolveCanonicalPlayerName(account.pseudo, playerAliases),
  );

  if (
    localSavedKey === canonKey ||
    playerPromos[canonKey] !== undefined ||
    playerPromos[rawKey] !== undefined
  ) {
    return null;
  }

  const handleDismiss = () => {
    setDismissed(true);
    try {
      window.sessionStorage.setItem(DISMISS_SESSION_KEY, "1");
    } catch {
      // Ignore
    }
  };

  const handlePickPromo = async (promoLevel: PlayerPromoLevel) => {
    setBusyValue(promoLevel);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/casual/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set_player_promo", promoLevel }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as {
          error?: string;
        } | null;
        setErrorMsg(data?.error ?? "Enregistrement impossible pour le moment.");
        setBusyValue(null);
        return;
      }
      setLocalSavedKey(canonKey);
      setBusyValue(null);
      refreshCasualSyncNow();
    } catch {
      setErrorMsg("Erreur réseau. Réessaie dans un instant.");
      setBusyValue(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="promo-survey-title"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1200,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "16px",
        backgroundColor: "var(--bg-overlay)",
      }}
    >
      <div
        className="card"
        style={{
          position: "relative",
          width: "100%",
          maxWidth: "380px",
          padding: "21px",
          display: "flex",
          flexDirection: "column",
          gap: "13px",
          border: "1px solid var(--border-ink)",
          boxShadow: "var(--ink-press-shadow)",
        }}
      >
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Fermer"
          style={{
            position: "absolute",
            top: "12px",
            right: "12px",
            background: "transparent",
            border: "none",
            color: "var(--ink-muted)",
            cursor: "pointer",
            padding: "4px",
          }}
        >
          <XIcon size={16} />
        </button>

        <div style={{ display: "flex", flexDirection: "column", gap: "5px" }}>
          <h2
            id="promo-survey-title"
            className="font-display"
            style={{
              margin: 0,
              fontSize: "28px",
              lineHeight: 1.05,
              textTransform: "uppercase",
              color: "var(--ink-primary)",
            }}
          >
            Ta promo à l&apos;ENSEIRB ?
          </h2>
          <p
            style={{
              margin: 0,
              fontSize: "13px",
              color: "var(--ink-secondary)",
              lineHeight: 1.45,
            }}
          >
            Pour compléter ton profil Coinch&apos;Eirb et les stats par
            promotion.
          </p>
        </div>

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "8px",
          }}
        >
          {PROMO_OPTIONS.map((opt) => {
            const isSaving = busyValue === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                className="btn btn-secondary"
                disabled={busyValue !== null}
                onClick={() => {
                  void handlePickPromo(opt.value);
                }}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  padding: "12px 14px",
                  width: "100%",
                  border: "1px solid var(--border-strong)",
                  transition: "transform 160ms var(--ease-out)",
                }}
              >
                <strong
                  className="font-display"
                  style={{
                    fontSize: "20px",
                    letterSpacing: "0.02em",
                    textTransform: "uppercase",
                  }}
                >
                  {opt.label}
                </strong>
                <span style={{ fontSize: "12px", color: "var(--ink-muted)" }}>
                  {isSaving && "Enregistrement..."}
                  {!isSaving && opt.sub}
                </span>
              </button>
            );
          })}
        </div>

        {errorMsg !== null && (
          <p
            style={{
              margin: 0,
              fontSize: "12px",
              color: "var(--status-fail)",
            }}
          >
            {errorMsg}
          </p>
        )}
      </div>
    </div>
  );
}
