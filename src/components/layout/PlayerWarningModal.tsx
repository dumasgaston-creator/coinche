"use client";

import { useState } from "react";
import { useClubAccount } from "@/lib/auth/use-club-account";
import { useCasualGamesStore } from "@/lib/casual/use-casual-store";
import { normalizeComparisonKey } from "@/lib/security/sanitize";
import { AlertTriangleIcon, CheckIcon } from "@/components/icons/Icons";

/**
 * Pop-up global d'avertissement ou de sanction envoye par l'Administrateur :
 * s'affiche automatiquement sur l'ecran du joueur concerne (quelle que soit la page)
 * jusqu'a ce qu'il clique sur « J'ai compris ».
 */
export function PlayerWarningModal() {
  const { account } = useClubAccount();
  const { playerWarnings } = useCasualGamesStore();
  const [ackedLocalIds, setAckedLocalIds] = useState<string[]>([]);

  if (account === null || playerWarnings.length === 0) {
    return null;
  }

  const pseudoKey = normalizeComparisonKey(account.pseudo);
  const firstKey = normalizeComparisonKey(account.firstName);

  const matchingWarning =
    playerWarnings.find((w) => {
      if (ackedLocalIds.includes(w.id)) {
        return false;
      }
      return w.targetPlayerKey === pseudoKey || w.targetPlayerKey === firstKey;
    }) ?? null;

  if (matchingWarning === null) {
    return null;
  }

  let borderColor = "#e8a628";
  let badgeBg = "rgba(232, 166, 40, 0.16)";
  let badgeColor = "#e8a628";
  if (
    matchingWarning.kind === "false_report_warning" ||
    matchingWarning.kind === "penalty_notice"
  ) {
    borderColor = "#c8342b";
    badgeBg = "rgba(200, 52, 43, 0.16)";
    badgeColor = "#ff6b63";
  }

  function handleAcknowledge() {
    if (matchingWarning === null) {
      return;
    }
    const targetId = matchingWarning.id;
    setAckedLocalIds((prev) => [...prev, targetId]);
    void fetch("/api/casual/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "ack_warning",
        warningId: targetId,
      }),
    }).catch(() => {});
  }

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="player-warning-title"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 120,
        backgroundColor: "rgba(16, 12, 10, 0.82)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "16px",
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: "430px",
          backgroundColor: "#161210",
          color: "#f7f2e8",
          borderRadius: "20px",
          border: `2.5px solid ${borderColor}`,
          padding: "22px",
          display: "flex",
          flexDirection: "column",
          gap: "14px",
          boxShadow: "0 24px 60px rgba(0, 0, 0, 0.65)",
        }}
      >
        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "8px",
            alignSelf: "flex-start",
            padding: "4px 10px",
            borderRadius: "999px",
            backgroundColor: badgeBg,
            color: badgeColor,
            fontSize: "11px",
            fontWeight: 800,
            letterSpacing: "0.06em",
            textTransform: "uppercase",
          }}
        >
          <AlertTriangleIcon size={14} />
          <span>Message officiel du Bureau Coinch&apos;Eirb</span>
        </div>

        <h2
          id="player-warning-title"
          className="font-display"
          style={{
            margin: 0,
            fontSize: "28px",
            fontWeight: 800,
            textTransform: "uppercase",
            lineHeight: 1.02,
            color: borderColor,
          }}
        >
          {matchingWarning.title}
        </h2>

        <p
          style={{
            margin: 0,
            fontSize: "15px",
            lineHeight: 1.5,
            color: "#f7f2e8",
            fontWeight: 600,
          }}
        >
          {matchingWarning.message}
        </p>

        <button
          type="button"
          className="btn btn-primary btn-full"
          style={{ borderRadius: "12px", minHeight: "46px", marginTop: "4px" }}
          onClick={handleAcknowledge}
        >
          <CheckIcon size={17} />
          <span>J&apos;ai compris</span>
        </button>
      </div>
    </div>
  );
}
