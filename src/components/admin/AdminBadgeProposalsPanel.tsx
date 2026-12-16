"use client";

import { useCallback, useEffect, useState } from "react";
import type {
  BadgeProposalRecord,
  BadgeProposalStatus,
} from "@/app/api/badges/proposals/route";

interface AdminBadgeProposalsPanelProps {
  onFeedback: (message: string, tone: "ok" | "error") => void;
}

// Liste des idees de badges proposees par les joueurs en debut de match (moderee dans /admin)
export function AdminBadgeProposalsPanel(props: AdminBadgeProposalsPanelProps) {
  const [proposals, setProposals] = useState<BadgeProposalRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/badges/proposals", { method: "GET" });
      if (!res.ok) {
        return;
      }
      const json = (await res.json()) as { proposals?: BadgeProposalRecord[] };
      if (Array.isArray(json.proposals)) {
        setProposals(json.proposals);
      }
    } catch {
      // Ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  const handleSetStatus = async (
    proposalId: string,
    status: BadgeProposalStatus,
  ) => {
    setBusyId(proposalId);
    try {
      const res = await fetch("/api/badges/proposals", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ proposalId, status }),
      });
      if (!res.ok) {
        props.onFeedback("Erreur lors de la mise à jour de la proposition.", "error");
        return;
      }
      const json = (await res.json()) as { proposals?: BadgeProposalRecord[] };
      if (Array.isArray(json.proposals)) {
        setProposals(json.proposals);
      }
      let label = "remise en attente";
      if (status === "approved") {
        label = "retenue";
      } else if (status === "rejected") {
        label = "refusée";
      }
      props.onFeedback(`Proposition de badge ${label}.`, "ok");
    } catch {
      props.onFeedback("Serveur injoignable.", "error");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section
      className="card"
      aria-label="Propositions de badges des joueurs"
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "10px",
        padding: "16px",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "10px",
          flexWrap: "wrap",
        }}
      >
        <div>
          <h2
            style={{
              margin: 0,
              fontFamily: "var(--font-display)",
              fontSize: "21px",
              textTransform: "uppercase",
            }}
          >
            Propositions de badges joueurs ({proposals.length})
          </h2>
          <p
            style={{
              margin: "2px 0 0",
              fontSize: "12.5px",
              color: "var(--text-muted)",
            }}
          >
            Idées envoyées par les joueurs via le pop-up de début de match.
          </p>
        </div>

        <button
          type="button"
          className="btn btn-sm btn-secondary"
          onClick={() => {
            void loadList();
          }}
        >
          Actualiser
        </button>
      </div>

      {loading && (
        <p style={{ margin: 0, fontSize: "13px", color: "var(--text-muted)" }}>
          Chargement des propositions...
        </p>
      )}

      {!loading && proposals.length === 0 && (
        <p style={{ margin: 0, fontSize: "13px", color: "var(--text-muted)" }}>
          Aucune idée de badge reçue pour l&apos;instant.
        </p>
      )}

      {!loading && proposals.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
          {proposals.map((item) => {
            let statusColor = "#E8A628";
            let statusText = "En attente";
            if (item.status === "approved") {
              statusColor = "#2D7D4E";
              statusText = "Retenu";
            } else if (item.status === "rejected") {
              statusColor = "#C8342B";
              statusText = "Refusé";
            }

            return (
              <div
                key={item.id}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "10px",
                  flexWrap: "wrap",
                  padding: "10px 12px",
                  borderRadius: "10px",
                  border: "1px solid var(--border-subtle)",
                  backgroundColor: "var(--surface-elevated)",
                }}
              >
                <div style={{ display: "flex", flexDirection: "column", gap: "2px", minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                    <strong style={{ fontSize: "14px" }}>{item.badgeName}</strong>
                    <span
                      style={{
                        fontSize: "11px",
                        fontWeight: 800,
                        color: statusColor,
                      }}
                    >
                      {statusText}
                    </span>
                  </div>
                  <span style={{ fontSize: "12.5px", color: "var(--text-muted)" }}>
                    {item.conditionText}
                  </span>
                  <span style={{ fontSize: "11px", color: "var(--text-muted)" }}>
                    Par {item.authorLabel} · {item.contextLabel}
                  </span>
                </div>

                <div style={{ display: "flex", gap: "6px" }}>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    disabled={busyId === item.id}
                    onClick={() => {
                      void handleSetStatus(item.id, "approved");
                    }}
                  >
                    Retenir
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    disabled={busyId === item.id}
                    onClick={() => {
                      void handleSetStatus(item.id, "rejected");
                    }}
                  >
                    Refuser
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
