"use client";

import { useEffect, useState, type FormEvent } from "react";
import { CheckIcon, ShieldBadgeIcon, XIcon } from "@/components/icons/Icons";

interface BadgeProposalMatchPopupProps {
  matchId: string | null;
  isMatchStart: boolean;
  authorLabel?: string;
  contextLabel: string;
}

const OPT_OUT_KEY = "coincheirb-badge-proposal-optout-v1";
const SEEN_MATCHES_KEY = "coincheirb-badge-proposal-seen-matches-v1";

function isOptedOut(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  try {
    return window.localStorage.getItem(OPT_OUT_KEY) === "1";
  } catch {
    return false;
  }
}

function readSeenMatchIds(): string[] {
  if (typeof window === "undefined") {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(SEEN_MATCHES_KEY);
    if (raw === null) {
      return [];
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter((x): x is string => typeof x === "string");
  } catch {
    return [];
  }
}

function markMatchSeen(matchId: string): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    const prev = readSeenMatchIds();
    if (prev.includes(matchId)) {
      return;
    }
    const next = [...prev.slice(-39), matchId];
    window.localStorage.setItem(SEEN_MATCHES_KEY, JSON.stringify(next));
  } catch {
    // Ignore
  }
}

// Pop-up propose a chaque debut de match (0 donne jouee) pr suggerer une idee de badge
export function BadgeProposalMatchPopup(props: BadgeProposalMatchPopupProps) {
  const [open, setOpen] = useState<boolean>(false);
  const [badgeName, setBadgeName] = useState<string>("");
  const [conditionText, setConditionText] = useState<string>("");
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sentSuccess, setSentSuccess] = useState<boolean>(false);

  useEffect(() => {
    const id = props.matchId;
    if (id === null || id.length === 0 || !props.isMatchStart) {
      return;
    }
    if (isOptedOut()) {
      return;
    }
    const seen = readSeenMatchIds();
    if (seen.includes(id)) {
      return;
    }
    markMatchSeen(id);
    setBadgeName("");
    setConditionText("");
    setErrorMsg(null);
    setSentSuccess(false);
    setOpen(true);
  }, [props.matchId, props.isMatchStart]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!open) {
    return null;
  }

  const handleNeverShowAgain = () => {
    try {
      window.localStorage.setItem(OPT_OUT_KEY, "1");
    } catch {
      // Ignore
    }
    setOpen(false);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMsg(null);

    const trimmedName = badgeName.trim();
    const trimmedCondition = conditionText.trim();
    if (trimmedName.length < 2 || trimmedCondition.length < 4) {
      setErrorMsg("Indique un nom de badge et la condition pour le débloquer.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/badges/proposals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          badgeName: trimmedName,
          conditionText: trimmedCondition,
          authorLabel: props.authorLabel ?? "",
          contextLabel: props.contextLabel,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setErrorMsg(
          json.error ?? "Impossible d'envoyer ta proposition pour le moment.",
        );
        return;
      }
      setSentSuccess(true);
      window.setTimeout(() => {
        setOpen(false);
      }, 1500);
    } catch {
      setErrorMsg("Connexion indisponible. Réessaie plus tard.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="badge-proposal-title"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 190,
        backgroundColor: "rgba(22, 18, 16, 0.72)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "16px",
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: "400px",
          borderRadius: "16px",
          backgroundColor: "var(--bg-card, #FFFDF8)",
          color: "var(--ink-primary, #161210)",
          border: "2px solid #E8A628",
          padding: "18px 16px 16px",
          display: "flex",
          flexDirection: "column",
          gap: "12px",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "flex-start",
            justifyContent: "space-between",
            gap: "10px",
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: "3px" }}>
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "5px",
                fontFamily: "var(--font-display)",
                fontSize: "12px",
                fontWeight: 800,
                letterSpacing: "0.08em",
                textTransform: "uppercase",
                color: "#A64622",
              }}
            >
              <ShieldBadgeIcon size={13} />
              <span>Début de match · Idée de badge</span>
            </span>
            <h2
              id="badge-proposal-title"
              className="font-display"
              style={{
                margin: 0,
                fontSize: "24px",
                fontWeight: 800,
                lineHeight: 1.02,
                textTransform: "uppercase",
              }}
            >
              Propose un badge qui te correspond
            </h2>
          </div>

          <button
            type="button"
            aria-label="Fermer"
            onClick={() => setOpen(false)}
            style={{
              width: "32px",
              height: "32px",
              borderRadius: "999px",
              border: "1px solid var(--border-subtle, rgba(22,18,16,0.2))",
              background: "transparent",
              color: "var(--ink-primary, #161210)",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
              flexShrink: 0,
            }}
          >
            <XIcon size={15} />
          </button>
        </div>

        <p
          style={{
            margin: 0,
            fontSize: "13px",
            lineHeight: 1.4,
            color: "var(--ink-secondary, #5C4F45)",
          }}
        >
          Une spécialité à la table ou un délire du bar ? Suggère ton badge, le
          Bureau l&apos;ajoutera au classement.
        </p>

        {sentSuccess && (
          <div
            role="status"
            style={{
              display: "flex",
              alignItems: "center",
              gap: "8px",
              padding: "10px 12px",
              borderRadius: "10px",
              backgroundColor: "rgba(45, 125, 78, 0.14)",
              border: "1px solid #2D7D4E",
              color: "#2D7D4E",
              fontSize: "13px",
              fontWeight: 700,
            }}
          >
            <CheckIcon size={16} />
            <span>Proposition envoyée au Bureau ! Bon match.</span>
          </div>
        )}

        {!sentSuccess && (
          <form
            onSubmit={(e) => {
              void handleSubmit(e);
            }}
            style={{ display: "flex", flexDirection: "column", gap: "10px" }}
          >
            <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
              <label
                htmlFor="badge-prop-name"
                style={{ fontSize: "12px", fontWeight: 700 }}
              >
                Nom du badge
              </label>
              <input
                id="badge-prop-name"
                type="text"
                maxLength={50}
                placeholder="Ex. Chuteur en série, Roi du 9 d'atout..."
                value={badgeName}
                onChange={(e) => setBadgeName(e.target.value)}
                style={{
                  width: "100%",
                  padding: "9px 11px",
                  borderRadius: "9px",
                  border: "1px solid var(--border-subtle, rgba(22,18,16,0.22))",
                  backgroundColor: "var(--bg-surface, #F7F2E8)",
                  color: "var(--ink-primary, #161210)",
                  fontSize: "13.5px",
                  fontWeight: 600,
                }}
              />
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
              <label
                htmlFor="badge-prop-cond"
                style={{ fontSize: "12px", fontWeight: 700 }}
              >
                Pourquoi / comment le débloquer
              </label>
              <textarea
                id="badge-prop-cond"
                rows={2}
                maxLength={200}
                placeholder="Ex. Annoncer et chuter 3 coinches dans la même soirée"
                value={conditionText}
                onChange={(e) => setConditionText(e.target.value)}
                style={{
                  width: "100%",
                  padding: "9px 11px",
                  borderRadius: "9px",
                  border: "1px solid var(--border-subtle, rgba(22,18,16,0.22))",
                  backgroundColor: "var(--bg-surface, #F7F2E8)",
                  color: "var(--ink-primary, #161210)",
                  fontSize: "13.5px",
                  fontWeight: 500,
                  resize: "vertical",
                }}
              />
            </div>

            {errorMsg !== null && (
              <p
                role="alert"
                style={{
                  margin: 0,
                  fontSize: "12px",
                  fontWeight: 700,
                  color: "#C8342B",
                }}
              >
                {errorMsg}
              </p>
            )}

            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                marginTop: "2px",
              }}
            >
              <button
                type="submit"
                className="btn btn-primary"
                disabled={submitting}
                style={{ flex: 1, minHeight: "40px" }}
              >
                {submitting && "Envoi..."}
                {!submitting && "Proposer ce badge"}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setOpen(false)}
                style={{ minHeight: "40px" }}
              >
                Passer
              </button>
            </div>

            <button
              type="button"
              onClick={handleNeverShowAgain}
              style={{
                alignSelf: "center",
                background: "transparent",
                border: "none",
                color: "var(--ink-muted, #6E6257)",
                fontSize: "11.5px",
                fontWeight: 600,
                textDecoration: "underline",
                cursor: "pointer",
                padding: "2px 6px",
              }}
            >
              Ne plus me proposer en début de match
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
