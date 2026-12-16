"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type TouchEvent,
} from "react";
import {
  ensureGsapPlugins,
  Flip,
  gsap,
  prefersReducedMotion,
} from "@/components/live/gsap-plugins";
import {
  exportRecapStoryPng,
  type RecapExportKind,
} from "@/lib/recap/recap-png-export";
import type { EveningRecapPayload } from "@/lib/recap/types";
import "@/components/recap/recap-stories.css";

interface EveningRecapStoriesProps {
  payload: EveningRecapPayload;
  onClose: () => void;
  onRequestPersonalCode: (teamCode: string) => void;
}

type StorySlideId =
  | "champions"
  | "finalists"
  | "bracket"
  | "annual"
  | "personal"
  | "share";

const STORY_SLIDES: readonly { id: StorySlideId; label: string }[] = [
  { id: "champions", label: "1/6 · Champions" },
  { id: "finalists", label: "2/6 · Finalistes" },
  { id: "bracket", label: "3/6 · L'arbre" },
  { id: "annual", label: "4/6 · Classement annuel" },
  { id: "personal", label: "5/6 · Ton parcours" },
  { id: "share", label: "6/6 · Partager" },
];

const SUIT_RAIN_ITEMS: readonly { id: number; glyph: string; left: number; color: string; delay: number }[] = [
  { id: 1, glyph: "♠", left: 10, color: "#161210", delay: 0 },
  { id: 2, glyph: "♥", left: 26, color: "#A64622", delay: 0.4 },
  { id: 3, glyph: "♦", left: 42, color: "#E8A628", delay: 0.2 },
  { id: 4, glyph: "♣", left: 58, color: "#2D7D4E", delay: 0.7 },
  { id: 5, glyph: "♠", left: 74, color: "#161210", delay: 0.3 },
  { id: 6, glyph: "♥", left: 88, color: "#A64622", delay: 0.6 },
];

// M6 : Stories plein ecran mobile (tap = suivant, glisser vers le bas = fermer, 375px-first)
export function EveningRecapStories(props: EveningRecapStoriesProps) {
  const [slideIdx, setSlideIdx] = useState<number>(0);
  const [treeMode, setTreeMode] = useState<"path" | "compact">("path");
  const [annualOrderedAfter, setAnnualOrderedAfter] = useState<boolean>(false);
  const [scoreDisplayA, setScoreDisplayA] = useState<number>(0);
  const [scoreDisplayB, setScoreDisplayB] = useState<number>(0);
  const [teamCodeInput, setTeamCodeInput] = useState<string>("");
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [dragOffsetY, setDragOffsetY] = useState<number>(0);

  const shellRef = useRef<HTMLDivElement | null>(null);
  const annualListRef = useRef<HTMLDivElement | null>(null);
  const flipStateRef = useRef<Flip.FlipState | null>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const currentSlide = STORY_SLIDES[slideIdx] ?? STORY_SLIDES[0];

  const goNext = useCallback(() => {
    setSlideIdx((prev) => {
      if (prev >= STORY_SLIDES.length - 1) {
        return prev;
      }
      return prev + 1;
    });
  }, []);

  const goPrev = useCallback(() => {
    setSlideIdx((prev) => {
      if (prev <= 0) {
        return 0;
      }
      return prev - 1;
    });
  }, []);

  // Clavier : Echap / Fleches
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        props.onClose();
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        goNext();
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        goPrev();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, [props, goNext, goPrev]);

  // Story 1 : Les 2 prenoms arrivent des 2 cotes + pluie d'enseignes
  useEffect(() => {
    if (currentSlide?.id !== "champions") {
      return;
    }
    ensureGsapPlugins();
    const shell = shellRef.current;
    if (shell === null || prefersReducedMotion()) {
      return;
    }

    const leftName = shell.querySelector<HTMLElement>(".m6-champ-left");
    const rightName = shell.querySelector<HTMLElement>(".m6-champ-right");
    const flakes = Array.from(
      shell.querySelectorAll<HTMLElement>(".m6-suit-flake"),
    );

    const tl = gsap.timeline();
    if (leftName !== null) {
      tl.fromTo(
        leftName,
        { x: -64, opacity: 0 },
        { x: 0, opacity: 1, duration: 0.55, ease: "power3.out" },
        0.1,
      );
    }
    if (rightName !== null) {
      tl.fromTo(
        rightName,
        { x: 64, opacity: 0 },
        { x: 0, opacity: 1, duration: 0.55, ease: "power3.out" },
        0.1,
      );
    }

    flakes.forEach((flake, idx) => {
      const spec = SUIT_RAIN_ITEMS[idx];
      if (spec === undefined) {
        return;
      }
      gsap.fromTo(
        flake,
        { y: -30, opacity: 0, rotation: -12 },
        {
          y: 680,
          opacity: 0.42,
          rotation: 120,
          duration: 3.8,
          delay: 0.45 + spec.delay,
          repeat: -1,
          ease: "none",
        },
      );
    });

    return () => {
      tl.kill();
      gsap.killTweensOf(flakes);
    };
  }, [currentSlide?.id]);

  // Story 2 : Defilement des scores jusqu'a la valeur finale
  useEffect(() => {
    if (currentSlide?.id !== "finalists") {
      return;
    }
    const targetA = props.payload.finalDuel.scoreA;
    const targetB = props.payload.finalDuel.scoreB;

    if (prefersReducedMotion()) {
      setScoreDisplayA(targetA);
      setScoreDisplayB(targetB);
      return;
    }

    const counter = { a: 0, b: 0 };
    const tween = gsap.to(counter, {
      a: targetA,
      b: targetB,
      duration: 1.15,
      ease: "power2.out",
      onUpdate: () => {
        setScoreDisplayA(Math.round(counter.a));
        setScoreDisplayB(Math.round(counter.b));
      },
    });

    return () => {
      tween.kill();
    };
  }, [currentSlide?.id, props.payload.finalDuel.scoreA, props.payload.finalDuel.scoreB]);

  // Story 3 : Parcours du champion puis bascule auto vers arbre compact
  useEffect(() => {
    if (currentSlide?.id !== "bracket") {
      return;
    }
    setTreeMode("path");
    if (prefersReducedMotion()) {
      return;
    }
    const timer = window.setTimeout(() => {
      setTreeMode("compact");
    }, 3600);
    return () => {
      window.clearTimeout(timer);
    };
  }, [currentSlide?.id]);

  // Story 4 : Reordonnancement Top 10 annuel avec GSAP Flip
  useEffect(() => {
    if (currentSlide?.id !== "annual") {
      setAnnualOrderedAfter(false);
      return;
    }
    ensureGsapPlugins();
    if (prefersReducedMotion()) {
      setAnnualOrderedAfter(true);
      return;
    }
    setAnnualOrderedAfter(false);
    const timer = window.setTimeout(() => {
      const list = annualListRef.current;
      if (list !== null) {
        const rows = Array.from(
          list.querySelectorAll<HTMLElement>(".m6-annual-row"),
        );
        flipStateRef.current = Flip.getState(rows);
      }
      setAnnualOrderedAfter(true);
    }, 650);

    return () => {
      window.clearTimeout(timer);
    };
  }, [currentSlide?.id]);

  useLayoutEffect(() => {
    if (!annualOrderedAfter || flipStateRef.current === null) {
      return;
    }
    const state = flipStateRef.current;
    flipStateRef.current = null;
    Flip.from(state, {
      duration: 0.78,
      ease: "power3.inOut",
      stagger: 0.03,
    });
  }, [annualOrderedAfter]);

  const displayedAnnualRows = useMemo(() => {
    const base = [...props.payload.annualTop10];
    if (!annualOrderedAfter) {
      return base.sort((a, b) => a.rankBefore - b.rankBefore);
    }
    return base.sort((a, b) => a.rankAfter - b.rankAfter);
  }, [props.payload.annualTop10, annualOrderedAfter]);

  // Gestes tactiles : glisser vers le bas = fermer
  const handleTouchStart = (event: TouchEvent<HTMLDivElement>) => {
    const touch = event.touches[0];
    if (touch === undefined) {
      return;
    }
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
  };

  const handleTouchMove = (event: TouchEvent<HTMLDivElement>) => {
    const start = touchStartRef.current;
    const touch = event.touches[0];
    if (start === null || touch === undefined) {
      return;
    }
    const dy = touch.clientY - start.y;
    if (dy > 12) {
      setDragOffsetY(Math.min(180, dy));
    }
  };

  const handleTouchEnd = (event: TouchEvent<HTMLDivElement>) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (dragOffsetY > 85) {
      setDragOffsetY(0);
      props.onClose();
      return;
    }
    setDragOffsetY(0);

    const touch = event.changedTouches[0];
    if (start === null || touch === undefined) {
      return;
    }
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) {
      if (dx < 0) {
        goNext();
      } else {
        goPrev();
      }
    }
  };

  const handleTapBody = (event: React.MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    if (
      target.closest("button") !== null ||
      target.closest("input") !== null ||
      target.closest("form") !== null
    ) {
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const relX = (event.clientX - rect.left) / Math.max(1, rect.width);
    if (relX < 0.28) {
      goPrev();
    } else {
      goNext();
    }
  };

  const handleCodeSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleaned = teamCodeInput.trim();
    if (cleaned.length > 0) {
      props.onRequestPersonalCode(cleaned);
    }
  };

  const handleExport = async (kind: RecapExportKind) => {
    setExportStatus("Génération du PNG...");
    const ok = await exportRecapStoryPng(props.payload, kind);
    if (ok) {
      setExportStatus("Image PNG téléchargée.");
    } else {
      setExportStatus("Export indisponible sur ce navigateur.");
    }
  };

  const isLastSlide = slideIdx === STORY_SLIDES.length - 1;

  return (
    <div
      className="m6-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Récap de la soirée Coinch'Eirb"
    >
      <div
        ref={shellRef}
        className="m6-shell"
        style={{ transform: `translateY(${dragOffsetY}px)` }}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      >
        {/* Segments de progression */}
        <div className="m6-progress-bars" aria-hidden="true">
          {STORY_SLIDES.map((s, idx) => {
            let state = "pending";
            if (idx < slideIdx) {
              state = "done";
            } else if (idx === slideIdx) {
              state = "active";
            }
            return (
              <div key={s.id} className="m6-progress-seg" data-state={state}>
                <div className="m6-progress-seg-fill" />
              </div>
            );
          })}
        </div>

        <header className="m6-top-row">
          <div className="m6-top-meta">
            <span className="m6-top-kicker">
              {currentSlide?.label ?? "Récap de la soirée"}
            </span>
            <span className="m6-top-sub">{props.payload.dateLabel}</span>
          </div>
          <button
            type="button"
            className="m6-close-btn"
            aria-label="Fermer le récap"
            onClick={props.onClose}
          >
            ×
          </button>
        </header>

        {/* Corps cliquable (tap droite = suivant, tap gauche = precedent) */}
        <div className="m6-body" onClick={handleTapBody}>
          {/* STORY 1 : CHAMPIONS */}
          {currentSlide?.id === "champions" && (
            <>
              <div className="m6-suit-rain" aria-hidden="true">
                {SUIT_RAIN_ITEMS.map((item) => (
                  <span
                    key={item.id}
                    className="m6-suit-flake"
                    style={{
                      left: `${item.left}%`,
                      color: item.color,
                      fontSize: "24px",
                    }}
                  >
                    {item.glyph}
                  </span>
                ))}
              </div>
              <h2 className="m6-story-title">Champions de la soirée</h2>
              <p className="m6-story-sub">
                {props.payload.tournamentTitle}
              </p>

              <div className="m6-champ-photo-wrap">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={props.payload.champion.winnerPhotoUrl}
                  alt={props.payload.champion.winnerPhotoCaption}
                  className="m6-champ-photo"
                />
              </div>

              <div className="m6-champ-names-row">
                <span className="m6-champ-first m6-champ-left">
                  {props.payload.champion.player1Name}
                </span>
                <span className="m6-champ-amp">&amp;</span>
                <span className="m6-champ-first m6-champ-right">
                  {props.payload.champion.player2Name}
                </span>
              </div>

              <span className="m6-champ-team-pill">
                {props.payload.champion.teamName}
              </span>
            </>
          )}

          {/* STORY 2 : FINALISTES */}
          {currentSlide?.id === "finalists" && (
            <>
              <h2 className="m6-story-title">Grande Finale · 1000 pts</h2>
              <p className="m6-story-sub">
                Score officiel de la table finale Coinch&apos;Eirb
              </p>

              <div className="m6-final-cards">
                <div
                  className="m6-final-team-card"
                  data-winner={String(
                    props.payload.finalDuel.winnerSide === "a",
                  )}
                >
                  <div className="m6-final-team-meta">
                    <strong className="m6-final-team-players">
                      {props.payload.finalDuel.teamAPlayers}
                    </strong>
                    <span className="m6-final-team-nick">
                      {props.payload.finalDuel.teamAName}
                    </span>
                  </div>
                  <span className="m6-final-score tabular-nums">
                    {scoreDisplayA}
                  </span>
                </div>

                <div className="m6-final-vs-divider">CONTRE</div>

                <div
                  className="m6-final-team-card"
                  data-winner={String(
                    props.payload.finalDuel.winnerSide === "b",
                  )}
                >
                  <div className="m6-final-team-meta">
                    <strong className="m6-final-team-players">
                      {props.payload.finalDuel.teamBPlayers}
                    </strong>
                    <span className="m6-final-team-nick">
                      {props.payload.finalDuel.teamBName}
                    </span>
                  </div>
                  <span className="m6-final-score tabular-nums">
                    {scoreDisplayB}
                  </span>
                </div>
              </div>
            </>
          )}

          {/* STORY 3 : PARCOURS DU CHAMPION PUIS ARBRE COMPACT 375PX */}
          {currentSlide?.id === "bracket" && (
            <>
              <h2 className="m6-story-title">L&apos;arbre de la soirée</h2>
              <div className="m6-mode-switch">
                <button
                  type="button"
                  className="m6-mode-btn"
                  data-active={String(treeMode === "path")}
                  onClick={() => setTreeMode("path")}
                >
                  Parcours du champion
                </button>
                <button
                  type="button"
                  className="m6-mode-btn"
                  data-active={String(treeMode === "compact")}
                  onClick={() => setTreeMode("compact")}
                >
                  Arbre compact
                </button>
              </div>

              {treeMode === "path" && (
                <div className="m6-path-list">
                  {props.payload.championPath.map((step) => (
                    <div key={step.id} className="m6-path-step">
                      <div className="m6-path-step-left">
                        <span className="m6-path-phase">
                          {step.phaseLabel} · {step.targetLabel}
                        </span>
                        <span className="m6-path-opp">
                          vs {step.opponentPlayers}
                        </span>
                      </div>
                      <span className="m6-path-score tabular-nums">
                        {step.scoreFor}–{step.scoreAgainst}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {treeMode === "compact" && (
                <div className="m6-compact-bracket">
                  {props.payload.compactBracket.map((round) => (
                    <div key={round.phase} className="m6-compact-round">
                      <span className="m6-compact-round-title">
                        {round.label} · {round.targetLabel} pts
                      </span>
                      {round.matches.map((m) => (
                        <div key={m.id} className="m6-compact-match">
                          <span>{m.teamA}</span>
                          <span className="tabular-nums">
                            {m.scoreA}–{m.scoreB}
                          </span>
                          <span>{m.teamB}</span>
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {/* STORY 4 : TOP 10 ANNUEL ANIME GSAP FLIP */}
          {currentSlide?.id === "annual" && (
            <>
              <h2 className="m6-story-title">Top 10 annuel</h2>
              <p className="m6-story-sub">
                Évolution après la soirée (classement {props.payload.schoolYear})
              </p>

              <div ref={annualListRef} className="m6-annual-list">
                {displayedAnnualRows.map((entry) => {
                  let deltaDir = "flat";
                  let deltaText = "=";
                  if (entry.rankDelta > 0) {
                    deltaDir = "up";
                    deltaText = `↑ +${entry.rankDelta}`;
                  } else if (entry.rankDelta < 0) {
                    deltaDir = "down";
                    deltaText = `↓ ${entry.rankDelta}`;
                  }

                  let shownRank = entry.rankBefore;
                  let shownPts = entry.pointsBefore;
                  if (annualOrderedAfter) {
                    shownRank = entry.rankAfter;
                    shownPts = entry.pointsAfter;
                  }

                  return (
                    <div
                      key={entry.playerId}
                      className="m6-annual-row"
                      data-champ={String(entry.isChampionTonight)}
                    >
                      <div className="m6-annual-left">
                        <span className="m6-annual-rank tabular-nums">
                          {shownRank}
                        </span>
                        <span className="m6-annual-name">
                          {entry.displayName}
                        </span>
                      </div>
                      <div className="m6-annual-right">
                        <span className="m6-annual-pts tabular-nums">
                          {shownPts}
                        </span>
                        <span
                          className="m6-delta-badge tabular-nums"
                          data-dir={deltaDir}
                        >
                          {deltaText}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {/* STORY 5 : TON PARCOURS */}
          {currentSlide?.id === "personal" && (
            <>
              <h2 className="m6-story-title">Ton parcours</h2>
              {props.payload.personalJourney !== null && (
                <>
                  <p className="m6-story-sub">
                    {props.payload.personalJourney.playersLabel} ·{" "}
                    {props.payload.personalJourney.teamName}
                  </p>
                  <div className="m6-personal-grid">
                    <div className="m6-personal-card m6-personal-card-wide">
                      <span className="m6-personal-label">Rang du soir</span>
                      <strong className="m6-personal-val">
                        {props.payload.personalJourney.eveningRankLabel}
                      </strong>
                    </div>
                    <div className="m6-personal-card">
                      <span className="m6-personal-label">Points marqués</span>
                      <strong className="m6-personal-val tabular-nums">
                        {props.payload.personalJourney.eveningPoints}
                      </strong>
                    </div>
                    <div className="m6-personal-card">
                      <span className="m6-personal-label">Matchs gagnés</span>
                      <strong className="m6-personal-val tabular-nums">
                        {props.payload.personalJourney.matchesWon}/
                        {props.payload.personalJourney.matchesPlayed}
                      </strong>
                    </div>
                    <div className="m6-personal-card m6-personal-card-wide">
                      <span className="m6-personal-label">
                        Place au classement annuel
                      </span>
                      <strong className="m6-personal-val tabular-nums">
                        #{props.payload.personalJourney.annualRankAfter}
                        {props.payload.personalJourney.annualRankDelta > 0 &&
                          ` (↑ +${props.payload.personalJourney.annualRankDelta})`}
                      </strong>
                    </div>
                  </div>
                </>
              )}

              {props.payload.personalJourney === null && (
                <>
                  <p className="m6-story-sub">
                    Entre ton code d&apos;équipe (ex. ATOUT ou CAPOT) pour voir
                    tes stats personnelles de la soirée.
                  </p>
                  <form className="m6-code-form" onSubmit={handleCodeSubmit}>
                    <input
                      type="text"
                      className="m6-code-input"
                      placeholder="Code d'équipe..."
                      value={teamCodeInput}
                      maxLength={24}
                      onChange={(e) => setTeamCodeInput(e.target.value)}
                    />
                    <button
                      type="submit"
                      className="m6-nav-btn m6-nav-btn-next"
                    >
                      Voir
                    </button>
                  </form>
                </>
              )}
            </>
          )}

          {/* STORY 6 : PARTAGER (EXPORT PNG) */}
          {currentSlide?.id === "share" && (
            <>
              <h2 className="m6-story-title">Partager la soirée</h2>
              <p className="m6-story-sub">
                Télécharge une carte verticale PNG (1080×1920) prête pour
                Instagram ou WhatsApp.
              </p>

              <div className="m6-share-actions">
                <button
                  type="button"
                  className="m6-share-btn"
                  onClick={() => {
                    void handleExport("champions");
                  }}
                >
                  Exporter PNG · Champions
                </button>

                {props.payload.personalJourney !== null && (
                  <button
                    type="button"
                    className="m6-share-btn m6-share-btn-secondary"
                    onClick={() => {
                      void handleExport("personal");
                    }}
                  >
                    Exporter PNG · Ton parcours
                  </button>
                )}

                {exportStatus !== null && (
                  <p className="m6-share-status" role="status">
                    {exportStatus}
                  </p>
                )}
              </div>
            </>
          )}
        </div>

        <footer className="m6-footer-nav">
          <button
            type="button"
            className="m6-nav-btn"
            disabled={slideIdx === 0}
            onClick={goPrev}
          >
            Précédent
          </button>

          <span className="m6-nav-hint">
            Tap = suivant · Glisser ↓ = fermer
          </span>

          {!isLastSlide && (
            <button
              type="button"
              className="m6-nav-btn m6-nav-btn-next"
              onClick={goNext}
            >
              Suivant
            </button>
          )}
          {isLastSlide && (
            <button
              type="button"
              className="m6-nav-btn m6-nav-btn-next"
              onClick={props.onClose}
            >
              Terminer
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}
