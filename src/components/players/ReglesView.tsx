"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangleIcon,
  ArrowRightIcon,
  BookOpenIcon,
  ClubSuitIcon,
  DiamondSuitIcon,
  HeartSuitIcon,
  SpadeSuitIcon,
  TrophyIcon,
} from "@/components/icons/Icons";
import {
  ELO_TOURNAMENT_STAGE_DELTAS,
  ELO_TOURNAMENT_STAGE_LABELS,
  type TournamentFinalStage,
} from "@/lib/casual/elo-engine";
import { ScoreSimulator } from "@/components/players/ScoreSimulator";

type CardOrderTab = "tout_atout" | "sans_atout" | "classique";

interface CardValueEntry {
  order: number;
  rank: string;
  shortRank: string;
  suitSymbol: string;
  isRed: boolean;
  points: number;
  highlight: boolean;
}

interface ChapterEntry {
  id: string;
  num: string;
  label: string;
}

const CHAPTERS: readonly ChapterEntry[] = [
  { id: "essentiel", num: "01", label: "Essentiel" },
  { id: "cartes", num: "02", label: "Cartes" },
  { id: "contrats", num: "03", label: "Contrats" },
  { id: "parlante", num: "04", label: "Parlante" },
  { id: "tournoi", num: "05", label: "Tournoi & Elo" },
  { id: "simulateur", num: "06", label: "Simulateur" },
];

const TOUT_ATOUT_CARDS: readonly CardValueEntry[] = [
  { order: 1, rank: "Valet", shortRank: "V", suitSymbol: "♠", isRed: false, points: 14, highlight: true },
  { order: 2, rank: "9", shortRank: "9", suitSymbol: "♥", isRed: true, points: 9, highlight: true },
  { order: 3, rank: "As", shortRank: "A", suitSymbol: "♦", isRed: true, points: 6, highlight: false },
  { order: 4, rank: "10", shortRank: "10", suitSymbol: "♣", isRed: false, points: 5, highlight: false },
  { order: 5, rank: "Roi", shortRank: "R", suitSymbol: "♥", isRed: true, points: 3, highlight: false },
  { order: 6, rank: "Dame", shortRank: "D", suitSymbol: "♠", isRed: false, points: 1, highlight: false },
  { order: 7, rank: "8", shortRank: "8", suitSymbol: "♦", isRed: true, points: 0, highlight: false },
  { order: 8, rank: "7", shortRank: "7", suitSymbol: "♣", isRed: false, points: 0, highlight: false },
];

const SANS_ATOUT_CARDS: readonly CardValueEntry[] = [
  { order: 1, rank: "As", shortRank: "A", suitSymbol: "♠", isRed: false, points: 19, highlight: true },
  { order: 2, rank: "10", shortRank: "10", suitSymbol: "♥", isRed: true, points: 10, highlight: true },
  { order: 3, rank: "Roi", shortRank: "R", suitSymbol: "♦", isRed: true, points: 4, highlight: false },
  { order: 4, rank: "Dame", shortRank: "D", suitSymbol: "♣", isRed: false, points: 3, highlight: false },
  { order: 5, rank: "Valet", shortRank: "V", suitSymbol: "♥", isRed: true, points: 2, highlight: false },
  { order: 6, rank: "9", shortRank: "9", suitSymbol: "♠", isRed: false, points: 0, highlight: false },
  { order: 7, rank: "8", shortRank: "8", suitSymbol: "♦", isRed: true, points: 0, highlight: false },
  { order: 8, rank: "7", shortRank: "7", suitSymbol: "♣", isRed: false, points: 0, highlight: false },
];

const CLASSIC_TRUMP_CARDS: readonly CardValueEntry[] = [
  { order: 1, rank: "Valet", shortRank: "V", suitSymbol: "♥", isRed: true, points: 20, highlight: true },
  { order: 2, rank: "9", shortRank: "9", suitSymbol: "♥", isRed: true, points: 14, highlight: true },
  { order: 3, rank: "As", shortRank: "A", suitSymbol: "♥", isRed: true, points: 11, highlight: false },
  { order: 4, rank: "10", shortRank: "10", suitSymbol: "♥", isRed: true, points: 10, highlight: false },
  { order: 5, rank: "Roi", shortRank: "R", suitSymbol: "♥", isRed: true, points: 4, highlight: false },
  { order: 6, rank: "Dame", shortRank: "D", suitSymbol: "♥", isRed: true, points: 3, highlight: false },
  { order: 7, rank: "8", shortRank: "8", suitSymbol: "♥", isRed: true, points: 0, highlight: false },
  { order: 8, rank: "7", shortRank: "7", suitSymbol: "♥", isRed: true, points: 0, highlight: false },
];

const CLASSIC_PLAIN_CARDS: readonly CardValueEntry[] = [
  { order: 1, rank: "As", shortRank: "A", suitSymbol: "♠", isRed: false, points: 11, highlight: true },
  { order: 2, rank: "10", shortRank: "10", suitSymbol: "♠", isRed: false, points: 10, highlight: true },
  { order: 3, rank: "Roi", shortRank: "R", suitSymbol: "♠", isRed: false, points: 4, highlight: false },
  { order: 4, rank: "Dame", shortRank: "D", suitSymbol: "♠", isRed: false, points: 3, highlight: false },
  { order: 5, rank: "Valet", shortRank: "V", suitSymbol: "♠", isRed: false, points: 2, highlight: false },
  { order: 6, rank: "9", shortRank: "9", suitSymbol: "♠", isRed: false, points: 0, highlight: false },
  { order: 7, rank: "8", shortRank: "8", suitSymbol: "♠", isRed: false, points: 0, highlight: false },
  { order: 8, rank: "7", shortRank: "7", suitSymbol: "♠", isRed: false, points: 0, highlight: false },
];

const TOURNAMENT_STAGE_ORDER: readonly TournamentFinalStage[] = [
  "winner",
  "finalist",
  "semifinals",
  "quarterfinals",
  "round_of_16",
  "pool_eliminated",
];

function getActiveAttr(isActive: boolean): "true" | "false" {
  if (isActive) {
    return "true";
  }
  return "false";
}

function getSuitAttr(isRed: boolean): "red" | "dark" {
  if (isRed) {
    return "red";
  }
  return "dark";
}

function getStageDeltaTone(stage: TournamentFinalStage): "loss" | "gain" | "podium" {
  if (stage === "pool_eliminated") {
    return "loss";
  }
  if (stage === "winner" || stage === "finalist") {
    return "podium";
  }
  return "gain";
}

function formatEloDelta(delta: number): string {
  if (delta > 0) {
    return `+${String(delta)} Elo`;
  }
  if (delta < 0) {
    return `−${String(Math.abs(delta))} Elo`;
  }
  return "0 Elo";
}

function renderCardGrid(entries: readonly CardValueEntry[]) {
  return (
    <div className="rg-cards-grid">
      {entries.map((card) => {
        const suitAttr = getSuitAttr(card.isRed);
        return (
          <div
            key={card.rank}
            className="rg-playing-card"
            data-highlight={getActiveAttr(card.highlight)}
          >
            <div className="rg-card-top">
              <span className="rg-card-order">#{card.order}</span>
              <span className="rg-card-suit-mark" data-suit={suitAttr}>
                <span>{card.shortRank}</span>
                <span>{card.suitSymbol}</span>
              </span>
            </div>

            <div className="rg-card-rank" data-suit={suitAttr}>
              {card.rank}
            </div>

            <span className="rg-card-pts">{card.points} pts</span>
          </div>
        );
      })}
    </div>
  );
}

// Page regles editorialisee (grille Fibonacci + sommaire scroll-spy)
export function ReglesView() {
  const [cardTab, setCardTab] = useState<CardOrderTab>("tout_atout");
  const [activeChapter, setActiveChapter] = useState<string>("essentiel");

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((entry) => entry.isIntersecting);
        if (visible.length === 0) {
          return;
        }
        visible.sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        const firstVisible = visible[0];
        if (!firstVisible) {
          return;
        }
        const firstId = firstVisible.target.getAttribute("id");
        if (firstId) {
          setActiveChapter(firstId);
        }
      },
      {
        rootMargin: "-18% 0px -62% 0px",
        threshold: 0.05,
      },
    );

    for (const chapter of CHAPTERS) {
      const el = document.getElementById(chapter.id);
      if (el) {
        observer.observe(el);
      }
    }

    return () => {
      observer.disconnect();
    };
  }, []);

  return (
    <div className="rg-shell">
      {/* Hero asymetrique 8:5 */}
      <header className="rg-hero-grid rg-enter">
        <div className="rg-hero-copy">
          <div className="rg-hero-head">
            <span className="eyebrow">
              <BookOpenIcon size={13} />
              <span>Règlement officiel · Coinch&apos;Eirb</span>
            </span>
            <h1 className="rg-title">Règles de jeu</h1>
            <p className="rg-lead">
              La référence rapide à poser à côté du tapis : ordre et valeurs
              des cartes, Belote dès 100, Coinche, Parlante et nouveau barème
              Elo tournoi.
            </p>
          </div>

          <div className="rg-hero-facts" aria-label="Repères rapides">
            <span className="rg-fact-pill">
              <span className="rg-fact-dot" aria-hidden="true" />
              <span>162 pts / donne</span>
            </span>
            <span className="rg-fact-pill">
              <span className="rg-fact-dot" aria-hidden="true" />
              <span>Belote dès 100</span>
            </span>
            <span className="rg-fact-pill">
              <span className="rg-fact-dot" aria-hidden="true" />
              <span>Parlante · 160 pts</span>
            </span>
          </div>
        </div>

        <aside className="rg-hero-media">
          <div className="rg-hero-photo-wrap">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/assets/media/soiree-table-cartes.jpg"
              alt="Table de coinche au bar de l'ENSEIRB"
              className="rg-hero-photo"
            />
          </div>
          <div className="rg-hero-caption">
            <span className="rg-hero-caption-kicker">Total d&apos;une donne</span>
            <strong className="rg-hero-caption-main">
              162 pts (152 + 10 de der)
            </strong>
            <span className="rg-hero-caption-sub">
              Hors Belote (20 pts), Capot (250) et Générale (500).
            </span>
          </div>
        </aside>
      </header>

      {/* Barre d'ancres sticky mobile */}
      <nav className="rg-mobile-nav" aria-label="Accès rapide aux chapitres">
        {CHAPTERS.map((chapter) => {
          const isCurrent = activeChapter === chapter.id;
          return (
            <a
              key={chapter.id}
              href={`#${chapter.id}`}
              className="rg-mobile-pill"
              data-active={getActiveAttr(isCurrent)}
              onClick={() => setActiveChapter(chapter.id)}
            >
              <span className="rg-mobile-pill-num">{chapter.num}</span>
              <span>{chapter.label}</span>
            </a>
          );
        })}
      </nav>

      {/* Corps principal 5fr : 13fr */}
      <div className="rg-layout rg-enter rg-delay-1">
        <aside className="rg-toc-rail" aria-label="Sommaire du règlement">
          <nav className="rg-toc-card">
            <span className="rg-toc-label">Chapitres</span>
            <ol className="rg-toc-list">
              {CHAPTERS.map((chapter) => {
                const isCurrent = activeChapter === chapter.id;
                return (
                  <li key={chapter.id}>
                    <a
                      href={`#${chapter.id}`}
                      className="rg-toc-link"
                      data-active={getActiveAttr(isCurrent)}
                      onClick={() => setActiveChapter(chapter.id)}
                    >
                      <span className="rg-toc-num">{chapter.num}</span>
                      <span>{chapter.label}</span>
                    </a>
                  </li>
                );
              })}
            </ol>
          </nav>

          <div className="rg-ref-box">
            <h2 className="rg-ref-title">Réflexe arbitrage</h2>
            <p className="rg-ref-text">
              Un doute sur une parlante ou un comptage en plein match de tournoi ?
              Alerte l&apos;équipe d&apos;arbitrage depuis ta table.
            </p>
            <Link href="/ma-table" className="rg-ref-link">
              <span>Ouvrir Ma table</span>
              <ArrowRightIcon size={14} />
            </Link>
          </div>
        </aside>

        <div className="rg-content">
          {/* 01 · Essentiel */}
          <section id="essentiel" className="rg-section" aria-labelledby="essentiel-heading">
            <div className="rg-section-head-stack">
              <span className="rg-chapter-num">01 · En 10 secondes</span>
              <h2 id="essentiel-heading" className="rg-h2">
                L&apos;essentiel à retenir
              </h2>
            </div>

            <div className="rg-quick-grid">
              <div className="rg-quick-card">
                <span className="rg-quick-kicker">Belote &amp; Rebelote</span>
                <span className="rg-quick-value">20 pts</span>
                <span className="rg-quick-sub">
                  Roi + Dame d&apos;atout. Baisse le seuil dès 100 uniquement.
                </span>
              </div>
              <div className="rg-quick-card">
                <span className="rg-quick-kicker">Chute simple</span>
                <span className="rg-quick-value">160 pts</span>
                <span className="rg-quick-sub">
                  Pour l&apos;adversaire. Le preneur marque 0 sur la donne.
                </span>
              </div>
              <div className="rg-quick-card">
                <span className="rg-quick-kicker">Multiplicateurs</span>
                <span className="rg-quick-value">×2 / ×4</span>
                <span className="rg-quick-sub">
                  Coinche ×2, Surcoinche ×4 sur l&apos;annonce ou la chute.
                </span>
              </div>
              <div className="rg-quick-card">
                <span className="rg-quick-kicker">8 plis sur 8</span>
                <span className="rg-quick-value">250 / 500</span>
                <span className="rg-quick-sub">
                  Capot annoncé (équipe) à 250. Générale (solo) à 500.
                </span>
              </div>
            </div>
          </section>

          {/* 02 · Valeurs des cartes */}
          <section
            id="cartes"
            className="rg-section rg-section-divider"
            aria-labelledby="cards-heading"
          >
            <div className="rg-section-head">
              <div className="rg-section-head-stack">
                <span className="rg-chapter-num">02 · Hiérarchie</span>
                <h2 id="cards-heading" className="rg-h2">
                  Ordre &amp; valeurs des cartes
                </h2>
              </div>
              <span className="rg-suits-strip" aria-hidden="true">
                <SpadeSuitIcon size={14} />
                <HeartSuitIcon size={14} style={{ color: "var(--status-fail)" }} />
                <ClubSuitIcon size={14} />
                <DiamondSuitIcon size={14} style={{ color: "var(--status-fail)" }} />
              </span>
            </div>

            <p className="rg-prose">
              Classées de la plus forte (<strong>#1</strong>) à la plus faible (
              <strong>#8</strong>). Les deux cartes maîtresses de chaque mode
              sont surlignées en ambre.
            </p>

            <div className="rg-tabs" role="tablist" aria-label="Mode de jeu">
              <button
                type="button"
                role="tab"
                aria-selected={cardTab === "tout_atout"}
                className="rg-tab-btn"
                data-active={getActiveAttr(cardTab === "tout_atout")}
                onClick={() => setCardTab("tout_atout")}
              >
                Tout Atout
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={cardTab === "sans_atout"}
                className="rg-tab-btn"
                data-active={getActiveAttr(cardTab === "sans_atout")}
                onClick={() => setCardTab("sans_atout")}
              >
                Sans Atout
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={cardTab === "classique"}
                className="rg-tab-btn"
                data-active={getActiveAttr(cardTab === "classique")}
                onClick={() => setCardTab("classique")}
              >
                Couleur
              </button>
            </div>

            {cardTab === "tout_atout" && (
              <div className="rg-cards-panel">
                {renderCardGrid(TOUT_ATOUT_CARDS)}
                <p className="rg-note-line">
                  Tout Atout (TA) : Valet 14, 9 : 9, As 6, 10 : 5, Roi 3, Dame
                  1, 8 et 7 : 0 · Total 152 pts + 10 de der = 162 pts.
                </p>
              </div>
            )}

            {cardTab === "sans_atout" && (
              <div className="rg-cards-panel">
                {renderCardGrid(SANS_ATOUT_CARDS)}
                <p className="rg-note-line">
                  Sans Atout (SA) : As 19, 10 : 10, Roi 4, Dame 3, Valet 2,
                  9 / 8 / 7 : 0 · Total 152 pts + 10 de der = 162 pts.
                </p>
              </div>
            )}

            {cardTab === "classique" && (
              <div className="rg-cards-panel">
                <div className="rg-cards-subhead">
                  <span className="badge badge-amber">Couleur d&apos;atout · 62 pts</span>
                </div>
                {renderCardGrid(CLASSIC_TRUMP_CARDS)}

                <div className="rg-cards-subhead" style={{ marginBlockStart: "8px" }}>
                  <span className="badge badge-neutral">Hors-atout · 30 pts × 3</span>
                </div>
                {renderCardGrid(CLASSIC_PLAIN_CARDS)}

                <p className="rg-note-line">
                  Mode Couleur : 62 pts à l&apos;atout + 30 pts par autre couleur
                  + 10 de der = 162 pts.
                </p>
              </div>
            )}
          </section>

          {/* 03 · Contrats, Belote & Coinche */}
          <section
            id="contrats"
            className="rg-section rg-section-divider"
            aria-labelledby="contracts-heading"
          >
            <div className="rg-section-head-stack">
              <span className="rg-chapter-num">03 · Comptage officiel</span>
              <h2 id="contracts-heading" className="rg-h2">
                Contrats, Belote &amp; Coinche
              </h2>
            </div>

            <ul className="rg-rule-list">
              <li className="rg-rule-row">
                <div className="rg-rule-meta">
                  <span className="rg-rule-title">Sans annonces</span>
                  <span className="badge badge-neutral">Règle stricte</span>
                </div>
                <p className="rg-prose">
                  Aucune annonce de main n&apos;est comptée (ni tierce, ni
                  cinquante, ni cent, ni carré). Pas de règle « partenaire ».
                </p>
              </li>

              <li className="rg-rule-row">
                <div className="rg-rule-meta">
                  <span className="rg-rule-title">Passé ou chuté</span>
                  <span className="badge badge-pass">Passé = Annonce</span>
                </div>
                <p className="rg-prose">
                  <strong>Contrat passé :</strong> le preneur marque uniquement
                  la valeur exacte de son annonce (jamais les points faits en
                  plis) et l&apos;adversaire marque 0.{" "}
                  <strong>Contrat chuté :</strong> le preneur marque 0 et
                  l&apos;adversaire marque 160 pts.
                </p>
              </li>

              <li className="rg-rule-row">
                <div className="rg-rule-meta">
                  <span className="rg-rule-title">Belote &amp; Rebelote</span>
                  <span className="badge badge-amber">20 pts · Seuil 100+</span>
                </div>
                <p className="rg-prose">
                  Vaut 20 pts. Elle baisse le seuil de plis à réaliser{" "}
                  <strong>à partir d&apos;un contrat de 100 uniquement</strong>{" "}
                  (100 avec Belote = 80 pts de plis requis ; sur 80 ou 90, le
                  seuil ne baisse pas). Elle reste hors points d&apos;annonce
                  marqués par le preneur.
                </p>
              </li>

              <li className="rg-rule-row">
                <div className="rg-rule-meta">
                  <span className="rg-rule-title">Coinche &amp; Surcoinche</span>
                  <span className="badge badge-terracotta">×2 / ×4</span>
                </div>
                <p className="rg-prose">
                  <strong>Coinche :</strong> double le contrat (ex. 130 passé =
                  260 pts ; chuté = 320 pts pour l&apos;adversaire).{" "}
                  <strong>Surcoinche :</strong> quadruple le contrat (ex. 130
                  passé = 520 pts ; chuté = 640 pts).
                </p>
              </li>

              <li className="rg-rule-row">
                <div className="rg-rule-meta">
                  <span className="rg-rule-title">Capot &amp; Générale</span>
                  <span className="badge badge-amber">250 / 500 pts</span>
                </div>
                <p className="rg-prose">
                  <strong>Capot annoncé et fait :</strong> 250 pts (les 8 plis
                  remportés par le binôme preneur).{" "}
                  <strong>Générale annoncée et faite :</strong> 500 pts (un
                  seul joueur remporte les 8 plis).
                </p>
              </li>
            </ul>

            <div className="rg-matrix-card">
              <div className="rg-matrix-head">
                <h3 className="rg-h3">Repères rapides de score</h3>
                <span className="badge badge-neutral">Points marqués</span>
              </div>
              <div className="rg-matrix-wrap">
                <table className="rg-matrix">
                  <thead>
                    <tr>
                      <th scope="col">Situation</th>
                      <th scope="col">Normal ×1</th>
                      <th scope="col">Coinche ×2</th>
                      <th scope="col">Surcoinche ×4</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td className="rg-matrix-label">Contrat 100 passé</td>
                      <td>100</td>
                      <td>200</td>
                      <td className="rg-matrix-strong">400</td>
                    </tr>
                    <tr>
                      <td className="rg-matrix-label">Contrat 130 passé</td>
                      <td>130</td>
                      <td>260</td>
                      <td className="rg-matrix-strong">520</td>
                    </tr>
                    <tr>
                      <td className="rg-matrix-label">Capot fait</td>
                      <td>250</td>
                      <td>500</td>
                      <td className="rg-matrix-strong">1000</td>
                    </tr>
                    <tr>
                      <td className="rg-matrix-label">Contrat chuté (adv.)</td>
                      <td>160</td>
                      <td>320</td>
                      <td className="rg-matrix-strong">640</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          {/* 04 · Sanction Parlante */}
          <section
            id="parlante"
            className="rg-section rg-section-divider"
            aria-labelledby="parlante-heading"
          >
            <div className="rg-section-head-stack">
              <span className="rg-chapter-num">04 · Discipline à la table</span>
            </div>

            <div className="rg-parlante">
              <div className="rg-parlante-head">
                <AlertTriangleIcon size={20} style={{ flexShrink: 0 }} />
                <h2 id="parlante-heading" className="rg-parlante-title">
                  Parlante : 160 pts immédiats
                </h2>
              </div>
              <p className="rg-parlante-body">
                Toute parlante (communication non autorisée sur les cartes ou le
                jeu du partenaire) est sanctionnée par{" "}
                <strong>
                  160 points attribués immédiatement à l&apos;équipe adverse
                </strong>
                . En cas de désaccord à la table, utilisez le bouton{" "}
                <strong>Appeler un arbitre</strong> dans Ma table.
              </p>
            </div>
          </section>

          {/* 05 · Tournoi & Barème Elo */}
          <section
            id="tournoi"
            className="rg-section rg-section-divider"
            aria-labelledby="tournoi-heading"
          >
            <div className="rg-section-head-stack">
              <span className="rg-chapter-num">05 · Compétition</span>
              <h2 id="tournoi-heading" className="rg-h2">
                Format tournoi &amp; barème Elo
              </h2>
            </div>

            <div className="rg-split-8-5">
              <div className="rg-panel">
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <TrophyIcon
                    size={18}
                    style={{ color: "var(--accent-amber)", flexShrink: 0 }}
                  />
                  <h3 className="rg-h3">Déroulement officiel</h3>
                </div>

                <ul className="rg-rule-list">
                  <li className="rg-rule-row" style={{ gridTemplateColumns: "minmax(0, 1fr)" }}>
                    <div className="rg-cards-subhead">
                      <span className="rg-rule-title">Phase de poules</span>
                      <span className="badge badge-amber">5 donnes (+ 6e)</span>
                    </div>
                    <p className="rg-prose">
                      Chaque match de poule se joue en 5 donnes. En cas
                      d&apos;égalité parfaite après la 5e donne, une{" "}
                      <strong>6e donne décisive</strong> départage immédiatement
                      les deux équipes.
                    </p>
                  </li>

                  <li className="rg-rule-row" style={{ gridTemplateColumns: "minmax(0, 1fr)" }}>
                    <div className="rg-cards-subhead">
                      <span className="rg-rule-title">Qualification &amp; départage</span>
                      <span className="badge badge-neutral">Goal-average</span>
                    </div>
                    <p className="rg-prose">
                      Sur 20 équipes (5 poules de 4), les 3 premiers de chaque
                      poule et le meilleur 4e se qualifient (16 équipes, pas de
                      consolante). Le goal-average correspond au total de points
                      marqués. En cas d&apos;égalité, l&apos;équipe issue de la{" "}
                      <strong>poule la plus forte</strong> (total cumulé de
                      points le plus élevé) passe devant.
                    </p>
                  </li>
                </ul>

                <div className="rg-targets-grid" aria-label="Scores cibles en phase finale">
                  <div className="rg-target-tile">
                    <span className="rg-target-stage">Huitièmes</span>
                    <span className="rg-target-score">500 pts</span>
                  </div>
                  <div className="rg-target-tile">
                    <span className="rg-target-stage">Quarts</span>
                    <span className="rg-target-score">600 pts</span>
                  </div>
                  <div className="rg-target-tile">
                    <span className="rg-target-stage">Demies</span>
                    <span className="rg-target-score">700 pts</span>
                  </div>
                  <div className="rg-target-tile">
                    <span className="rg-target-stage">Finale</span>
                    <span className="rg-target-score">1000 pts</span>
                  </div>
                </div>
              </div>

              <div className="rg-panel">
                <div className="rg-cards-subhead">
                  <h3 className="rg-h3">Barème Elo tournoi</h3>
                  <span className="badge badge-amber">Fixe</span>
                </div>

                <ul className="rg-elo-list" aria-label="Points Elo par stade final atteint">
                  {TOURNAMENT_STAGE_ORDER.map((stage) => {
                    const delta = ELO_TOURNAMENT_STAGE_DELTAS[stage];
                    return (
                      <li key={stage} className="rg-elo-row">
                        <span className="rg-elo-stage">
                          {ELO_TOURNAMENT_STAGE_LABELS[stage]}
                        </span>
                        <span
                          className="rg-elo-delta"
                          data-tone={getStageDeltaTone(stage)}
                        >
                          {formatEloDelta(delta)}
                        </span>
                      </li>
                    );
                  })}
                </ul>

                <p className="rg-note-line">
                  Paliers non cumulatifs : seul le stade final atteint compte
                  (peu importe le nombre de matchs joués). Les parties au bar
                  restent en Elo classique (base 1000).
                </p>
              </div>
            </div>
          </section>

          {/* 06 · Simulateur */}
          <ScoreSimulator />

          {/* Navigation de sortie */}
          <div className="rg-footer-actions">
            <Link href="/ma-table" className="btn btn-primary">
              <span>Revenir à Ma table</span>
              <ArrowRightIcon size={18} />
            </Link>
            <Link href="/classement" className="btn btn-secondary">
              <span>Voir le classement Elo</span>
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
