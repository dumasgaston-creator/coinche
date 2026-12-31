"use client";

import { useState } from "react";
import {
  BELOTE_MIN_CONTRACT_THRESHOLD,
  calculateCoincheDealScore,
} from "@/lib/tournament/scoring";
import type {
  BidMultiplierType,
  ContractBidKind,
} from "@/lib/tournament/types";

const CONTRACT_VALUES: readonly number[] = [
  80, 90, 100, 110, 120, 130, 140, 150, 160, 170, 180,
];

function getActiveAttr(isActive: boolean): "true" | "false" {
  if (isActive) {
    return "true";
  }
  return "false";
}

// Simulateur de score aligne sur le reglement officiel Coinch'Eirb
export function ScoreSimulator() {
  const [takerSide, setTakerSide] = useState<"team_a" | "team_b">("team_a");
  const [contractKind, setContractKind] = useState<ContractBidKind>("points");
  const [contractPoints, setContractPoints] = useState<number>(100);
  const [multiplier, setMultiplier] = useState<BidMultiplierType>("normal");
  const [takerHasBelote, setTakerHasBelote] = useState<boolean>(false);
  const [passed, setPassed] = useState<boolean>(true);
  const [parlanteAgainstTaker, setParlanteAgainstTaker] = useState<number>(0);

  const result = calculateCoincheDealScore({
    takerSide,
    contractKind,
    contractPoints,
    multiplier,
    passed,
    takerHasBelote,
    parlanteCountForTakerOpponent: parlanteAgainstTaker,
  });

  let beloteBadgeLabel = "Non";
  if (takerHasBelote) {
    beloteBadgeLabel = "Activée";
  }

  let teamAWinner = false;
  let teamBWinner = false;
  if (result.pointsTeamA > result.pointsTeamB) {
    teamAWinner = true;
  } else if (result.pointsTeamB > result.pointsTeamA) {
    teamBWinner = true;
  }

  let thresholdExplanation = "Tous les 8 plis requis par l’équipe preneuse.";
  if (contractKind === "generale") {
    thresholdExplanation =
      "Un seul joueur du binôme preneur doit remporter les 8 plis.";
  } else if (result.effectiveTrickThreshold !== null) {
    if (takerHasBelote && contractPoints >= BELOTE_MIN_CONTRACT_THRESHOLD) {
      thresholdExplanation = `Seuil abaissé par la Belote : ${String(result.effectiveTrickThreshold)} pts de plis requis (au lieu de ${String(contractPoints)}). Belote hors score d’annonce.`;
    } else if (takerHasBelote) {
      thresholdExplanation = `Seuil maintenu à ${String(result.effectiveTrickThreshold)} pts : la Belote ne baisse le contrat qu’à partir de 100.`;
    } else {
      thresholdExplanation = `${String(result.effectiveTrickThreshold)} pts de plis requis pour passer le contrat.`;
    }
  }

  let outcomeSummary = "Contrat passé : le preneur marque la valeur de son annonce.";
  if (!passed) {
    outcomeSummary = `Contrat chuté : l’adversaire marque ${String(160 * result.appliedMultiplier)} pts (160 × ${String(result.appliedMultiplier)}).`;
  }

  return (
    <section
      id="simulateur"
      className="rg-section rg-section-divider"
      aria-labelledby="sim-heading"
    >
      <div className="rg-section-head-stack">
        <span className="rg-chapter-num">06 · Vérification en direct</span>
        <h2 id="sim-heading" className="rg-h2">
          Simulateur de score de donne
        </h2>
        <p className="rg-prose">
          Teste une annonce, une Belote, une Coinche ou une sanction de
          parlante pour vérifier le résultat instantanément.
        </p>
      </div>

      <div className="rg-sim-grid">
        <div className="rg-sim-controls">
          <div className="rg-sim-group">
            <span className="rg-sim-label">Équipe preneuse</span>
            <div className="rg-sim-seg-2" role="group" aria-label="Équipe preneuse">
              <button
                type="button"
                className="rg-sim-seg-btn"
                data-active={getActiveAttr(takerSide === "team_a")}
                onClick={() => setTakerSide("team_a")}
              >
                Équipe A (Nous)
              </button>
              <button
                type="button"
                className="rg-sim-seg-btn"
                data-active={getActiveAttr(takerSide === "team_b")}
                onClick={() => setTakerSide("team_b")}
              >
                Équipe B (Eux)
              </button>
            </div>
          </div>

          <div className="rg-sim-group">
            <span className="rg-sim-label">Type de contrat</span>
            <div className="rg-tabs" role="group" aria-label="Type de contrat">
              <button
                type="button"
                className="rg-tab-btn"
                data-active={getActiveAttr(contractKind === "points")}
                onClick={() => setContractKind("points")}
              >
                Points
              </button>
              <button
                type="button"
                className="rg-tab-btn"
                data-active={getActiveAttr(contractKind === "capot")}
                onClick={() => setContractKind("capot")}
              >
                Capot (250)
              </button>
              <button
                type="button"
                className="rg-tab-btn"
                data-active={getActiveAttr(contractKind === "generale")}
                onClick={() => setContractKind("generale")}
              >
                Générale (500)
              </button>
            </div>
          </div>

          {contractKind === "points" && (
            <div className="rg-sim-group">
              <span className="rg-sim-label">Annonce choisie</span>
              <div className="rg-sim-chips">
                {CONTRACT_VALUES.map((val) => {
                  return (
                    <button
                      key={val}
                      type="button"
                      className="rg-sim-chip"
                      data-active={getActiveAttr(contractPoints === val)}
                      onClick={() => setContractPoints(val)}
                    >
                      {val}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="rg-sim-group">
            <span className="rg-sim-label">Multiplicateur</span>
            <div className="rg-tabs" role="group" aria-label="Multiplicateur">
              <button
                type="button"
                className="rg-tab-btn"
                data-active={getActiveAttr(multiplier === "normal")}
                onClick={() => setMultiplier("normal")}
              >
                Normal ×1
              </button>
              <button
                type="button"
                className="rg-tab-btn"
                data-active={getActiveAttr(multiplier === "coinche")}
                onClick={() => setMultiplier("coinche")}
              >
                Coinche ×2
              </button>
              <button
                type="button"
                className="rg-tab-btn"
                data-active={getActiveAttr(multiplier === "surcoinche")}
                onClick={() => setMultiplier("surcoinche")}
              >
                Surcoinche ×4
              </button>
            </div>
          </div>

          {contractKind === "points" && (
            <button
              type="button"
              className="rg-sim-toggle"
              data-active={getActiveAttr(takerHasBelote)}
              aria-pressed={takerHasBelote}
              onClick={() => setTakerHasBelote(!takerHasBelote)}
            >
              <span>Belote &amp; Rebelote chez le preneur (20 pts)</span>
              <span className="badge badge-amber">{beloteBadgeLabel}</span>
            </button>
          )}

          <div className="rg-sim-group">
            <span className="rg-sim-label">Issue de la donne</span>
            <div className="rg-sim-seg-2" role="group" aria-label="Issue de la donne">
              <button
                type="button"
                className="rg-sim-seg-btn"
                data-active={getActiveAttr(passed)}
                onClick={() => setPassed(true)}
              >
                Contrat passé
              </button>
              <button
                type="button"
                className="rg-sim-seg-btn"
                data-active={getActiveAttr(!passed)}
                onClick={() => setPassed(false)}
              >
                Contrat chuté
              </button>
            </div>
          </div>

          <div className="rg-sim-stepper">
            <div>
              <div className="rg-sim-stepper-title">
                Parlante(s) sanctionnée(s)
              </div>
              <div className="rg-sim-stepper-sub">
                +160 pts attribués à l’adversaire par parlante
              </div>
            </div>
            <div className="rg-sim-stepper-controls">
              <button
                type="button"
                className="rg-stepper-btn"
                aria-label="Retirer une parlante"
                onClick={() =>
                  setParlanteAgainstTaker(Math.max(0, parlanteAgainstTaker - 1))
                }
              >
                −
              </button>
              <span className="rg-stepper-val">{parlanteAgainstTaker}</span>
              <button
                type="button"
                className="rg-stepper-btn"
                aria-label="Ajouter une parlante"
                onClick={() =>
                  setParlanteAgainstTaker(Math.min(4, parlanteAgainstTaker + 1))
                }
              >
                +
              </button>
            </div>
          </div>
        </div>

        <aside className="rg-sim-result" aria-live="polite">
          <span className="rg-sim-result-kicker">Résultat de la donne</span>

          <div className="rg-sim-scores">
            <div className="rg-sim-team" data-winner={getActiveAttr(teamAWinner)}>
              <span className="rg-sim-team-label">Équipe A</span>
              <span className="rg-sim-team-pts">+{result.pointsTeamA}</span>
            </div>
            <div className="rg-sim-team" data-winner={getActiveAttr(teamBWinner)}>
              <span className="rg-sim-team-label">Équipe B</span>
              <span className="rg-sim-team-pts">+{result.pointsTeamB}</span>
            </div>
          </div>

          <div className="rg-sim-detail">
            <p className="rg-sim-meta">
              <strong>Seuil de plis :</strong> {thresholdExplanation}
            </p>
            <p className="rg-sim-meta">
              <strong>Calcul :</strong> {outcomeSummary}
              {parlanteAgainstTaker > 0 && (
                <span>
                  {" "}
                  (Parlante : +{String(parlanteAgainstTaker * 160)} pts ajoutés
                  à l’adversaire.)
                </span>
              )}
            </p>
          </div>
        </aside>
      </div>
    </section>
  );
}
