"use client";

import { useState } from "react";
import Link from "next/link";
import { publishLiveMomentTrigger } from "@/components/live/moments/moment-bus";
import { broadcastTournamentFinishedLocal } from "@/lib/recap/recap-signal";
import type {
  DemoFinalVariant,
  LiveMomentId,
} from "@/components/live/moments/types";

interface AdminLiveMomentsPanelProps {
  tournamentId: string;
  onFeedback: (message: string, tone: "ok" | "error") => void;
}

interface MomentRowSpec {
  id: Exclude<LiveMomentId, "M3_match_advance">;
  code: string;
  title: string;
  description: string;
  shortcut: string;
  finalVariant?: DemoFinalVariant;
}

const MOMENT_ROWS: readonly MomentRowSpec[] = [
  {
    id: "M1_verdict",
    code: "M1",
    title: "Verdict des poules",
    description: "Cascade des poules, tampons verts #2D7D4E et compteur de qualifiés",
    shortcut: "V",
  },
  {
    id: "M2_repechage",
    code: "M2",
    title: "Repêchage",
    description: "Suspense meilleurs 3es/4es avec roulement et départage poule la plus forte",
    shortcut: "R",
  },
  {
    id: "M3_bracket_deal",
    code: "M3",
    title: "Arbre vivant · Distribution",
    description: "Paquet central (Flip), tracé des connecteurs (DrawSVG) et route du repêché",
    shortcut: "B",
  },
  {
    id: "M4_semifinals",
    code: "M4",
    title: "Demi-finales (700 pts)",
    description: "Écran partagé duel par duel avec parcours, puis focus colonne demies",
    shortcut: "D",
  },
  {
    id: "M5_final",
    code: "M5",
    title: "Grande Finale · Intro (1000 pts)",
    description: "Face-à-face finalistes en 1000 points avec parcours complet",
    shortcut: "F",
    finalVariant: "intro",
  },
  {
    id: "M5_final",
    code: "M5+",
    title: "Champions & Stats de soirée",
    description: "Photo des vainqueurs, pluie d'enseignes SVG puis bilan de la soirée",
    shortcut: "F",
    finalVariant: "champion",
  },
];

// Panneau admin de pilotage temps reel des moments /live (auth admin verifiee cote serveur)
export function AdminLiveMomentsPanel(props: AdminLiveMomentsPanelProps) {
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [lastTriggeredCode, setLastTriggeredCode] = useState<string | null>(
    null,
  );

  const handleDispatchMoment = async (
    row: MomentRowSpec,
    forceReplay: boolean,
  ) => {
    const actionKey = `${row.code}:${String(forceReplay)}`;
    setBusyKey(actionKey);

    try {
      const bodyPayload: Record<string, unknown> = {
        action: "trigger_live_moment",
        tournamentId: props.tournamentId,
        momentId: row.id,
        forceReplay,
      };
      if (row.finalVariant !== undefined) {
        bodyPayload.demoFinalVariant = row.finalVariant;
      }

      const res = await fetch("/api/admin/control", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(bodyPayload),
      });

      const data = (await res.json()) as {
        error?: string;
        broadcastedRealtime?: boolean;
      };

      if (!res.ok) {
        props.onFeedback(
          data.error ?? "Droits administrateur requis pour piloter le projecteur /live.",
          "error",
        );
        return;
      }

      // Diffusion locale immediate (BroadcastChannel + localStorage) apres feu vert serveur
      publishLiveMomentTrigger({
        momentId: row.id,
        source: "admin",
        forceReplay,
        demoFinalVariant: row.finalVariant,
      });

      setLastTriggeredCode(row.code);
      let verb = "lancé";
      if (forceReplay) {
        verb = "rejoué";
      }
      let transportLabel = "canal local";
      if (data.broadcastedRealtime === true) {
        transportLabel = "Supabase Realtime + local";
      }
      props.onFeedback(
        `Moment ${row.code} (${row.title}) ${verb} sur /live (${transportLabel}).`,
        "ok",
      );
    } catch {
      props.onFeedback(
        "Impossible de joindre le serveur pour lancer le moment sur /live.",
        "error",
      );
    } finally {
      setBusyKey(null);
    }
  };

  const handleBroadcastMobileRecap = async () => {
    setBusyKey("M6_recap");
    try {
      const res = await fetch("/api/recap/evening", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "publish_tournament_finished",
          tournamentId: props.tournamentId,
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        broadcastedRealtime?: boolean;
      };
      if (!res.ok) {
        props.onFeedback(
          data.error ?? "Droits administrateur requis pour diffuser le récap mobile.",
          "error",
        );
        return;
      }

      broadcastTournamentFinishedLocal(props.tournamentId);
      let channelLabel = "canal local";
      if (data.broadcastedRealtime === true) {
        channelLabel = "Supabase Realtime + local";
      }
      props.onFeedback(
        `Signal M6 "Tournoi terminé" envoyé vers les téléphones (${channelLabel}).`,
        "ok",
      );
    } catch {
      props.onFeedback(
        "Impossible de diffuser le récap mobile pour le moment.",
        "error",
      );
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <section
      className="card"
      aria-label="Pilotage des moments projecteur /live"
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "12px",
        padding: "16px",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "12px",
          flexWrap: "wrap",
        }}
      >
        <div>
          <h2
            style={{
              margin: 0,
              fontFamily: "var(--font-display)",
              fontSize: "22px",
              textTransform: "uppercase",
              letterSpacing: "0.03em",
            }}
          >
            Régie Moments Vidéoprojecteur (/live)
          </h2>
          <p
            style={{
              margin: "2px 0 0",
              fontSize: "13px",
              color: "var(--text-muted)",
            }}
          >
            Déclenchement temps réel sécurisé côté serveur pour caler les animations sur le micro.
          </p>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            disabled={busyKey !== null}
            onClick={() => {
              void handleBroadcastMobileRecap();
            }}
            title="Diffuse le signal léger Tournoi terminé vers les téléphones (M6)"
          >
            {busyKey === "M6_recap" && "Diffusion M6..."}
            {busyKey !== "M6_recap" && "Diffuser M6 Récap mobile"}
          </button>

          <Link
            href="/live"
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-sm btn-secondary"
          >
            Ouvrir /live
          </Link>
        </div>
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(290px, 1fr))",
          gap: "10px",
        }}
      >
        {MOMENT_ROWS.map((row) => {
          const launchKey = `${row.code}:false`;
          const replayKey = `${row.code}:true`;
          const isLaunching = busyKey === launchKey;
          const isReplaying = busyKey === replayKey;
          const isLast = lastTriggeredCode === row.code;

          let cardBorder = "1px solid var(--border-subtle)";
          if (isLast) {
            cardBorder = "1px solid #E8A628";
          }

          return (
            <div
              key={row.code}
              style={{
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                gap: "10px",
                padding: "12px",
                borderRadius: "10px",
                border: cardBorder,
                backgroundColor: "var(--surface-elevated)",
              }}
            >
              <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "8px",
                  }}
                >
                  <strong
                    style={{
                      fontFamily: "var(--font-display)",
                      fontSize: "17px",
                      letterSpacing: "0.03em",
                      textTransform: "uppercase",
                    }}
                  >
                    {row.code} · {row.title}
                  </strong>
                  <span
                    className="tabular-nums"
                    style={{
                      fontSize: "11px",
                      fontWeight: 700,
                      padding: "2px 7px",
                      borderRadius: "6px",
                      backgroundColor: "rgba(232, 166, 40, 0.16)",
                      color: "#E8A628",
                    }}
                  >
                    Touche {row.shortcut}
                  </span>
                </div>
                <span style={{ fontSize: "12.5px", color: "var(--text-muted)" }}>
                  {row.description}
                </span>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  disabled={busyKey !== null}
                  onClick={() => {
                    void handleDispatchMoment(row, false);
                  }}
                >
                  {isLaunching && "Envoi..."}
                  {!isLaunching && "Lancer"}
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-secondary"
                  disabled={busyKey !== null}
                  onClick={() => {
                    void handleDispatchMoment(row, true);
                  }}
                >
                  {isReplaying && "Envoi..."}
                  {!isReplaying && "Rejouer"}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
