"use client";

import { useCallback, useEffect, useRef, useState, type TouchEvent } from "react";
import { BadgeArtwork } from "@/components/badges/BadgeArtwork";
import {
  ArrowRightIcon,
  CrownIcon,
  SparklesIcon,
  TrophyIcon,
  XIcon,
} from "@/components/icons/Icons";
import { readSoundEnabledPreference } from "@/components/live/sound-engine";
import type { EvaluatedBadge } from "@/lib/badges/badges-engine";
import type { PersonalRecap2026 } from "@/lib/recap/recap-2026-engine";
import {
  createStoryMusicController,
  type StoryMusicController,
} from "@/lib/recap/story-music";

export interface Recap2026StoryModalProps {
  personalRecap: PersonalRecap2026;
  unlockedBadges: readonly EvaluatedBadge[];
  onClose: () => void;
  onExportPng: () => void;
  exportMsg: string | null;
}

const TOTAL_SLIDES = 5;

function formatSigned(val: number): string {
  if (val > 0) {
    return `+${val}`;
  }
  return String(val);
}

// Story 2026 interactive plein ecran (musique groove, tap, swipe, clavier & export)
export function Recap2026StoryModal(props: Recap2026StoryModalProps) {
  const { personalRecap, unlockedBadges, onClose, onExportPng, exportMsg } =
    props;
  const { player } = personalRecap;

  const [slideIndex, setSlideIndex] = useState<number>(0);
  const [animatedElo, setAnimatedElo] = useState<number>(player.annualPoints);
  const [shareMsg, setShareMsg] = useState<string | null>(null);
  const [musicMuted, setMusicMuted] = useState<boolean>(false);
  const touchStartXRef = useRef<number | null>(null);
  const musicRef = useRef<StoryMusicController | null>(null);
  const prevSlideRef = useRef<number>(0);

  // Musique de fond lounge 112 BPM pendant toute la Story
  useEffect(() => {
    const startMuted = !readSoundEnabledPreference();
    setMusicMuted(startMuted);
    const controller = createStoryMusicController(startMuted);
    musicRef.current = controller;
    controller.start();
    return () => {
      controller.stop();
      musicRef.current = null;
    };
  }, []);

  // Petit carillon discret quand on change de slide
  useEffect(() => {
    if (prevSlideRef.current !== slideIndex) {
      prevSlideRef.current = slideIndex;
      musicRef.current?.playSlideChime();
    }
  }, [slideIndex]);

  const handleToggleMusic = () => {
    const nextMuted = !musicMuted;
    setMusicMuted(nextMuted);
    musicRef.current?.setMuted(nextMuted);
  };

  // Count-up Elo sur la slide 1 (respecte prefers-reduced-motion)
  useEffect(() => {
    if (slideIndex !== 0) {
      return;
    }
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      setAnimatedElo(player.annualPoints);
      return;
    }
    const startVal = Math.max(800, player.annualPoints - 140);
    const targetVal = player.annualPoints;
    const duration = 520;
    const startTime = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setAnimatedElo(Math.round(startVal + (targetVal - startVal) * eased));
      if (t < 1) {
        rafId = window.requestAnimationFrame(tick);
      }
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [slideIndex, player.annualPoints]);

  // Reset de la slide quand on change de joueur
  useEffect(() => {
    setSlideIndex(0);
    setShareMsg(null);
  }, [player.playerKey]);

  // Bloque le scroll du body pendant la Story
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const goPrev = useCallback(() => {
    setSlideIndex((prev) => Math.max(0, prev - 1));
  }, []);

  const goNext = useCallback(() => {
    setSlideIndex((prev) => Math.min(TOTAL_SLIDES - 1, prev + 1));
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      } else if (e.key === "ArrowRight") {
        goNext();
      } else if (e.key === "ArrowLeft") {
        goPrev();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, goNext, goPrev]);

  const handleTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    const first = e.touches[0];
    if (first !== undefined) {
      touchStartXRef.current = first.clientX;
    }
  };

  const handleTouchEnd = (e: TouchEvent<HTMLDivElement>) => {
    const startX = touchStartXRef.current;
    touchStartXRef.current = null;
    if (startX === null) {
      return;
    }
    const last = e.changedTouches[0];
    if (last === undefined) {
      return;
    }
    const dx = last.clientX - startX;
    if (dx <= -45) {
      goNext();
    } else if (dx >= 45) {
      goPrev();
    }
  };

  const handleCopyShareLink = () => {
    if (typeof window === "undefined") {
      return;
    }
    const url = `${window.location.origin}/recap-2026?player=${encodeURIComponent(player.playerKey)}&story=1`;
    void navigator.clipboard?.writeText(url).then(() => {
      setShareMsg("Lien de la Story copié !");
      window.setTimeout(() => setShareMsg(null), 2000);
    });
  };

  const isRankOne = player.isPlaced && player.rank === 1;
  const slideIndices = [0, 1, 2, 3, 4];

  return (
    <div
      className="r26-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Story 2026 de ${player.displayName}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        className="r26-modal-stage"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        {/* Barres de progression */}
        <div className="r26-modal-progress">
          {slideIndices.map((idx) => {
            let scaleX = 0;
            if (idx <= slideIndex) {
              scaleX = 1;
            }
            return (
              <div key={idx} className="r26-modal-track">
                <div
                  className="r26-modal-fill"
                  style={{ transform: `scaleX(${scaleX})` }}
                />
              </div>
            );
          })}
        </div>

        {/* Filigrane subtil d'enseignes */}
        <div className="r26-modal-watermark" aria-hidden="true">
          <span className="r26-wm-spade">♠</span>
          <span className="r26-wm-heart">♥</span>
          <span className="r26-wm-diamond">♦</span>
          <span className="r26-wm-club">♣</span>
        </div>

        {/* En-tete Story */}
        <div className="r26-modal-header">
          <span className="r26-caption-kicker">
            Récap 2026 · {player.displayName}
          </span>
          <div style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
            <button
              type="button"
              className="r26-modal-sound-btn"
              data-muted={String(musicMuted)}
              aria-label="Activer ou couper la musique"
              onClick={handleToggleMusic}
            >
              {!musicMuted && "Son ON"}
              {musicMuted && "Muet"}
            </button>
            <button
              type="button"
              className="r26-modal-close"
              aria-label="Fermer la Story"
              onClick={onClose}
            >
              <XIcon size={15} />
            </button>
          </div>
        </div>

        {/* Zones de tap gauche / droite */}
        <button
          type="button"
          className="r26-tap-left"
          aria-label="Slide précédente"
          onClick={goPrev}
        />
        <button
          type="button"
          className="r26-tap-right"
          aria-label="Slide suivante"
          onClick={goNext}
        />

        {/* Corps des 5 slides */}
        <div className="r26-modal-body" key={`slide-${player.playerKey}-${slideIndex}`}>
          {slideIndex === 0 && (
            <>
              <div className="r26-story-stack">
                <span className="r26-rank-chip">
                  {isRankOne && <CrownIcon size={13} />}
                  {!isRankOne && <TrophyIcon size={13} />}
                  <span>{personalRecap.rankDisplay}</span>
                </span>
                <h2 className="r26-modal-name">{player.displayName}</h2>
                <span className="r26-caption-sub">Coinch&apos;Eirb · Saison 2026</span>
              </div>

              <div>
                <div className="r26-modal-elo">{animatedElo}</div>
                <span className="r26-caption-sub">Elo final 2026</span>
              </div>

              <div className="r26-modal-stat">
                <span>Bilan 2026</span>
                <strong>
                  {player.gamesWon}V – {player.gamesLost}D ({player.winRatePercent}%)
                </strong>
              </div>
              <div className="r26-modal-stat">
                <span>Matchs disputés</span>
                <strong>
                  {player.casualGames} BAR · {player.tournamentGames} Tournoi
                </strong>
              </div>
            </>
          )}

          {slideIndex === 1 && (
            <>
              <div className="r26-story-stack">
                <span className="r26-caption-kicker">Temps forts 2026</span>
                <h2 className="r26-modal-h2">Tes pics de forme</h2>
              </div>

              <div className="r26-modal-stat">
                <span>Plus longue série</span>
                <strong style={{ color: "#e8a628" }}>
                  {personalRecap.bestStreak}V d&apos;affilée
                </strong>
              </div>
              <div className="r26-modal-stat">
                <span>Meilleur gain Elo</span>
                <strong style={{ color: "#7dd3a2" }}>
                  +{personalRecap.bestGainDelta} pts
                </strong>
              </div>
              <div className="r26-modal-stat">
                <span>Palier tournoi</span>
                <strong>
                  {personalRecap.tournamentStageLabel ?? "Aucun tournoi"}
                </strong>
              </div>
              <div className="r26-modal-stat">
                <span>Goal-average net</span>
                <strong>{formatSigned(player.netBalance)} pts</strong>
              </div>
              <div className="r26-modal-stat">
                <span>Contrats majeurs</span>
                <strong>
                  {player.capotsCount} Cap · {player.generalesCount} Gén · {player.coinchesCount} Coi
                </strong>
              </div>
            </>
          )}

          {slideIndex === 2 && (
            <>
              <div className="r26-story-stack">
                <span className="r26-caption-kicker">Alliés &amp; Rivaux</span>
                <h2 className="r26-modal-h2">Ton écosystème 2026</h2>
              </div>

              <div className="r26-modal-stat">
                <span>Meilleur binôme</span>
                <strong>
                  {player.bestPartner?.name ?? "—"}
                  {player.bestPartner !== null && ` (${player.bestPartner.wins}V)`}
                </strong>
              </div>
              {personalRecap.bestDuoLabel !== null && (
                <div className="r26-modal-stat">
                  <span>Duo de l&apos;année</span>
                  <strong>
                    {personalRecap.bestDuoLabel}
                    {personalRecap.bestDuoElo !== null &&
                      ` · ${personalRecap.bestDuoElo}`}
                  </strong>
                </div>
              )}
              <div className="r26-modal-stat">
                <span>Victime préférée</span>
                <strong style={{ color: "#7dd3a2" }}>
                  {player.favoriteVictim?.name ?? "—"}
                  {player.favoriteVictim !== null &&
                    ` (${player.favoriteVictim.wins}V)`}
                </strong>
              </div>
              <div className="r26-modal-stat">
                <span>Bête noire</span>
                <strong style={{ color: "#f18a84" }}>
                  {player.nemesis?.name ?? "—"}
                  {player.nemesis !== null && ` (${player.nemesis.losses}D)`}
                </strong>
              </div>
            </>
          )}

          {slideIndex === 3 && (
            <>
              <div className="r26-story-stack">
                <span className="r26-caption-kicker">Style &amp; Trophées</span>
                <h2 className="r26-modal-h2" style={{ color: "#e8a628" }}>
                  {personalRecap.archetypeTitle}
                </h2>
                <p className="r26-caption-sub" style={{ margin: 0 }}>
                  {personalRecap.archetypeSubtitle}
                </p>
              </div>

              <div className="r26-modal-badges">
                {unlockedBadges.slice(0, 4).map((b) => (
                  <div key={b.definition.id} className="r26-modal-badge-item">
                    <BadgeArtwork badge={b.definition} size={62} />
                    <span>{b.definition.shortLabel}</span>
                  </div>
                ))}
                {unlockedBadges.length === 0 && (
                  <span className="r26-caption-sub">
                    Tes prochains badges s&apos;afficheront ici.
                  </span>
                )}
              </div>

              <div className="r26-modal-stat">
                <span>Badges débloqués</span>
                <strong style={{ color: "#e8a628" }}>{unlockedBadges.length}</strong>
              </div>
            </>
          )}

          {slideIndex === 4 && (
            <>
              <div className="r26-story-stack">
                <span className="r26-caption-kicker">Partage ta saison</span>
                <h2 className="r26-modal-h2">Cap sur 2027 !</h2>
                <p className="r26-caption-sub" style={{ margin: 0 }}>
                  Les compteurs 2027 repartent à 1000 Elo — ton bilan 2026 reste
                  gravé dans le classement Toute la vie.
                </p>
              </div>

              <div className="r26-modal-stat">
                <span>{player.displayName}</span>
                <strong style={{ color: "#e8a628" }}>
                  {player.annualPoints} Elo · {personalRecap.rankDisplay}
                </strong>
              </div>

              <div className="r26-modal-share-actions">
                <button
                  type="button"
                  className="btn btn-primary r26-tactile"
                  style={{ width: "100%" }}
                  onClick={onExportPng}
                >
                  <SparklesIcon size={15} />
                  <span>Télécharger l&apos;image</span>
                </button>
                <button
                  type="button"
                  className="btn btn-secondary r26-tactile"
                  style={{
                    width: "100%",
                    color: "#f7f2e8",
                    borderColor: "rgba(255,253,248,0.3)",
                  }}
                  onClick={handleCopyShareLink}
                >
                  <span>{shareMsg ?? "Partager le lien"}</span>
                </button>
                {exportMsg !== null && (
                  <span className="r26-modal-feedback" role="status">
                    {exportMsg}
                  </span>
                )}
              </div>
            </>
          )}
        </div>

        {/* Pied de page Story */}
        <div className="r26-modal-footer">
          <span className="r26-caption-sub">
            Slide {slideIndex + 1} / {TOTAL_SLIDES}
          </span>
          {slideIndex < TOTAL_SLIDES - 1 && (
            <button
              type="button"
              className="btn btn-sm btn-primary r26-tactile"
              onClick={goNext}
            >
              <span>Suivant</span>
              <ArrowRightIcon size={14} />
            </button>
          )}
          {slideIndex === TOTAL_SLIDES - 1 && (
            <button
              type="button"
              className="btn btn-sm btn-secondary r26-tactile"
              style={{
                color: "#f7f2e8",
                borderColor: "rgba(255,253,248,0.3)",
              }}
              onClick={() => setSlideIndex(0)}
            >
              <span>Revoir</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
