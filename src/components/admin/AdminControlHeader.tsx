"use client";

import { useState, type FormEvent } from "react";
import {
  ArrowRightIcon,
  CheckIcon,
  ClockIcon,
  EditIcon,
  LockIcon,
  TrophyIcon,
} from "@/components/icons/Icons";
import { formatTournamentStatusLabel } from "@/components/admin/admin-demo-data";
import type { AdminTournamentMeta } from "@/components/admin/admin-types";
import type { TournamentStatus } from "@/types/database";

interface AdminControlHeaderProps {
  tournament: AdminTournamentMeta;
  checkedInCount: number;
  totalTeamCount: number;
  openAlertsCount: number;
  adminDisplayName: string;
  hasPools?: boolean;
  hasKnockout?: boolean;
  isTournamentFinished?: boolean;
  winnerPairLabel?: string | null;
  syncMode?: "supabase" | "local";
  syncRevision?: number;
  isSubmitting: boolean;
  onAdminLogout: () => void;
  onUpdateTournamentTitle: (nextTitle: string) => void;
  onTogglePlayerScoreEditing: () => void;
  onGeneratePools: () => void;
  onAdvanceToKnockout: () => void;
  onSetTournamentPhase: (status: TournamentStatus) => void;
  onThresholdChange: (nextThreshold: number) => void;
  onResetTournament: () => void;
  onArchiveAndCloseTournament?: (customTitle: string) => void;
}

const TOURNAMENT_PHASE_STEPS: Array<{
  status: TournamentStatus;
  label: string;
}> = [
  { status: "checkin", label: "Check-in 18h30" },
  { status: "pools", label: "Poules (5 donnes)" },
  { status: "round_of_16", label: "8es · 500 pts" },
  { status: "quarterfinals", label: "Quarts · 600 pts" },
  { status: "semifinals", label: "Demies · 700 pts" },
  { status: "final", label: "Finale · 1000 pts" },
];

export function AdminControlHeader(props: AdminControlHeaderProps) {
  const [editingTitle, setEditingTitle] = useState<boolean>(false);
  const [titleDraft, setTitleDraft] = useState<string>(props.tournament.title);
  const [archiveTitleDraft, setArchiveTitleDraft] = useState<string>(
    props.tournament.title,
  );
  const [confirmCleanReset, setConfirmCleanReset] = useState<boolean>(false);

  const hasPools = props.hasPools === true;
  const hasKnockout = props.hasKnockout === true;
  const isFinished = props.isTournamentFinished === true;

  function handleSaveTitle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleaned = titleDraft.trim();
    if (cleaned.length >= 3) {
      props.onUpdateTournamentTitle(cleaned);
      setArchiveTitleDraft(cleaned);
    }
    setEditingTitle(false);
  }

  let lockSwitchButtonText = "Verrouiller la saisie joueurs";
  let lockSwitchButtonClass = "btn btn-sm btn-ghost-danger";
  let lockStatusTitle = "Saisie joueurs autorisée";

  if (!props.tournament.playerScoreEditingEnabled) {
    lockSwitchButtonText = "Réautoriser la saisie joueurs";
    lockSwitchButtonClass = "btn btn-sm btn-pass";
    lockStatusTitle = "Saisie joueurs verrouillée";
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
      {/* BLOC DE CLOTURE & ARCHIVAGE DES QUE L'ARBRE OU LA FINALE EST LA */}
      {hasKnockout && props.onArchiveAndCloseTournament !== undefined && (
        <section
          className="card-ruled"
          style={{
            border: "2px solid #E8A628",
            backgroundColor: "var(--bg-card)",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "14px",
              flexWrap: "wrap",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={props.tournament.posterUrl}
                alt="Affiche du tournoi"
                width={64}
                height={64}
                style={{
                  borderRadius: "10px",
                  objectFit: "cover",
                  border: "1.5px solid #E8A628",
                  flexShrink: 0,
                }}
              />
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                  {isFinished && (
                    <span className="badge badge-pass">
                      <CheckIcon size={12} />
                      <span>TOURNOI TERMINÉ</span>
                    </span>
                  )}
                  {!isFinished && (
                    <span className="badge badge-amber">
                      <span>PHASE FINALE EN COURS</span>
                    </span>
                  )}
                  {props.winnerPairLabel !== null &&
                    props.winnerPairLabel !== undefined && (
                      <span className="badge badge-amber">
                        Vainqueur : {props.winnerPairLabel}
                      </span>
                    )}
                </div>

                <h2
                  className="section-title"
                  style={{ marginTop: "6px", fontSize: "24px" }}
                >
                  Clôturer &amp; Stocker ce tournoi dans l&apos;historique
                </h2>
                <p
                  style={{
                    margin: "4px 0 0",
                    fontSize: "13px",
                    color: "var(--ink-secondary)",
                  }}
                >
                  Archive toutes les poules, l&apos;arbre final (8es → Finale) et
                  l&apos;affiche dans <code>/classement → Tournois</code>, puis
                  prépare une feuille vierge pour ton prochain tournoi.
                </p>
              </div>
            </div>

            <div
              style={{
                display: "flex",
                gap: "8px",
                flexWrap: "wrap",
                alignItems: "center",
              }}
            >
              <input
                type="text"
                className="field-input"
                style={{ minWidth: "240px", minHeight: "42px", fontWeight: 700 }}
                value={archiveTitleDraft}
                onChange={(e) => setArchiveTitleDraft(e.target.value)}
                placeholder="Nom du tournoi à archiver"
              />
              <button
                type="button"
                className="btn btn-primary"
                style={{ minHeight: "42px", fontWeight: 800 }}
                onClick={() => {
                  if (props.onArchiveAndCloseTournament !== undefined) {
                    props.onArchiveAndCloseTournament(archiveTitleDraft);
                  }
                }}
              >
                <TrophyIcon size={17} />
                <span>Clôturer, Stocker &amp; Nouveau Tournoi</span>
              </button>
            </div>
          </div>
        </section>
      )}

      <header className="admin-command-bar">
        <div className="admin-command-top">
          <div className="admin-title-block">
            <span className="eyebrow">
              <TrophyIcon size={14} />
              <span>
                État : {formatTournamentStatusLabel(props.tournament.status)} ·{" "}
                {props.checkedInCount} équipes
              </span>
            </span>

            {!editingTitle && (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "10px",
                  flexWrap: "wrap",
                  marginTop: "4px",
                }}
              >
                <h2 className="admin-main-title">{props.tournament.title}</h2>
                <button
                  type="button"
                  className="btn btn-sm btn-secondary"
                  onClick={() => {
                    setTitleDraft(props.tournament.title);
                    setEditingTitle(true);
                  }}
                >
                  <EditIcon size={13} />
                  <span>Renommer</span>
                </button>
              </div>
            )}

            {editingTitle && (
              <form
                onSubmit={handleSaveTitle}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "8px",
                  flexWrap: "wrap",
                  marginTop: "4px",
                }}
              >
                <input
                  type="text"
                  className="admin-auth-input"
                  style={{ minWidth: "260px" }}
                  value={titleDraft}
                  maxLength={80}
                  onChange={(e) => setTitleDraft(e.target.value)}
                />
                <button type="submit" className="btn btn-sm btn-primary">
                  Enregistrer
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-secondary"
                  onClick={() => setEditingTitle(false)}
                >
                  Annuler
                </button>
              </form>
            )}
          </div>

          <div
            className="admin-phase-rail"
            role="group"
            aria-label="Phases du tournoi"
          >
            {TOURNAMENT_PHASE_STEPS.map((step) => {
              const isCurrent = props.tournament.status === step.status;
              return (
                <button
                  key={step.status}
                  type="button"
                  className="admin-phase-step"
                  data-current={String(isCurrent)}
                  onClick={() => props.onSetTournamentPhase(step.status)}
                >
                  {isCurrent && <CheckIcon size={13} />}
                  <span>{step.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div
          className="admin-command-actions"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "10px",
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
            <span style={{ fontSize: "13px", fontWeight: 700 }}>
              {lockStatusTitle}
            </span>
            <button
              type="button"
              className={lockSwitchButtonClass}
              onClick={props.onTogglePlayerScoreEditing}
              disabled={props.isSubmitting}
            >
              <LockIcon size={14} />
              <span>{lockSwitchButtonText}</span>
            </button>
          </div>

          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            {/* Etape 1 : Visible uniquement tant que les poules ne sont pas generees */}
            {!hasPools && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={props.onGeneratePools}
                disabled={props.isSubmitting || props.checkedInCount < 4}
              >
                <ClockIcon size={17} />
                <span>
                  1. Valider check-in &amp; Générer les poules (
                  {props.checkedInCount} éq.)
                </span>
              </button>
            )}

            {/* Etape 2 : Visible uniquement pendant les poules, avant l'arbre final */}
            {hasPools && !hasKnockout && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={props.onAdvanceToKnockout}
                disabled={props.isSubmitting}
              >
                <ArrowRightIcon size={17} />
                <span>2. Clôturer les poules &amp; Générer l&apos;Arbre (8es)</span>
              </button>
            )}

            <button
              type="button"
              className="btn btn-sm btn-secondary"
              onClick={() => setConfirmCleanReset(true)}
            >
              <span>Nouveau tournoi vierge (0 éq.)</span>
            </button>
          </div>
        </div>
      </header>

      {confirmCleanReset && (
        <div className="banner banner-fail" role="alert">
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "12px",
              width: "100%",
              flexWrap: "wrap",
            }}
          >
            <span>
              Repartir sur un tournoi vierge sans archiver (0 équipe, 0 match) ?
            </span>
            <div style={{ display: "inline-flex", gap: "8px" }}>
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                onClick={() => setConfirmCleanReset(false)}
              >
                Annuler
              </button>
              <button
                type="button"
                className="btn btn-sm btn-fail"
                onClick={() => {
                  setConfirmCleanReset(false);
                  props.onResetTournament();
                }}
              >
                Confirmer remise à zéro
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
