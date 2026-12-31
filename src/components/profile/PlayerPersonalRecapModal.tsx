"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { BadgeArtwork } from "@/components/badges/BadgeArtwork";
import { ArrowRightIcon, SparklesIcon, TrophyIcon, XIcon } from "@/components/icons/Icons";
import type { EvaluatedBadge } from "@/lib/badges/badges-engine";
import type {
  PlayerAnnualStandingLive,
  PlayerMatchHistoryEntry,
} from "@/lib/casual/casual-store";

interface PlayerPersonalRecapModalProps {
  player: PlayerAnnualStandingLive;
  history: readonly PlayerMatchHistoryEntry[];
  unlockedBadges: readonly EvaluatedBadge[];
  bestDuoLabel: string | null;
  bestDuoElo: number | null;
  onClose: () => void;
}

function resolveArchetype(params: {
  player: PlayerAnnualStandingLive;
  bestWinStreak: number;
}): { title: string; subtitle: string } {
  const { player, bestWinStreak } = params;
  if (player.generalesCount > 0) {
    return {
      title: "Roi de la Générale",
      subtitle: "Aucune peur des grands contrats à 500 pts.",
    };
  }
  if (bestWinStreak >= 6) {
    return {
      title: "Machine à Séries",
      subtitle: `${bestWinStreak} victoires d'affilée : intouchable au BAR.`,
    };
  }
  if (player.capotsCount >= 3) {
    return {
      title: "Prédateur du Capot",
      subtitle: "Quand tu prends, tu ramasses les 8 plis.",
    };
  }
  if (player.coinchesCount >= 4) {
    return {
      title: "Sniper de Coinche",
      subtitle: "Tu adores punir les annonces trop gourmandes.",
    };
  }
  if (player.tournamentPoints >= 75) {
    return {
      title: "Joueur de Tournoi",
      subtitle: "Tu réponds présent quand la pression monte.",
    };
  }
  if (player.winRatePercent >= 65 && player.gamesPlayed >= 5) {
    return {
      title: "Valeur Sûre",
      subtitle: "Régulier, propre, difficile à renverser.",
    };
  }
  return {
    title: "Pilier du BAR",
    subtitle: "Présent autour du tapis, prêt pour la prochaine donne.",
  };
}

function exportPersonalRecapPng(params: {
  player: PlayerAnnualStandingLive;
  bestWinStreak: number;
  bestGainDelta: number;
  tournamentStageLabel: string | null;
  unlockedCount: number;
  archetypeTitle: string;
}): boolean {
  if (typeof document === "undefined") {
    return false;
  }
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 1080;
    canvas.height = 1920;
    const ctx = canvas.getContext("2d");
    if (ctx === null) {
      return false;
    }

    const grad = ctx.createLinearGradient(0, 0, 1080, 1920);
    grad.addColorStop(0, "#1A2D21");
    grad.addColorStop(0.55, "#14100E");
    grad.addColorStop(1, "#2A1B14");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1080, 1920);

    // Cadre hairline or
    ctx.strokeStyle = "rgba(232, 166, 40, 0.55)";
    ctx.lineWidth = 4;
    ctx.strokeRect(56, 56, 968, 1808);

    ctx.fillStyle = "#E8A628";
    ctx.font = "700 36px sans-serif";
    ctx.fillText("COINCH'EIRB · RÉCAP SAISON 2026-2027", 110, 160);

    ctx.fillStyle = "#F7F2E8";
    ctx.font = "800 104px sans-serif";
    ctx.fillText(params.player.displayName.toUpperCase(), 110, 310);

    ctx.fillStyle = "#CBBDB0";
    ctx.font = "600 40px sans-serif";
    ctx.fillText(params.archetypeTitle, 110, 380);

    // Elo central
    ctx.fillStyle = "#E8A628";
    ctx.font = "800 180px sans-serif";
    ctx.fillText(`${params.player.annualPoints}`, 110, 620);
    ctx.fillStyle = "#F7F2E8";
    ctx.font = "700 48px sans-serif";
    let rankText = "PLACEMENT EN COURS";
    if (params.player.isPlaced && params.player.rank > 0) {
      rankText = `RANG #${params.player.rank} · ELO ANNUEL`;
    }
    ctx.fillText(rankText, 110, 695);

    // Cartes stats
    const rows: Array<[string, string]> = [
      ["BILAN", `${params.player.gamesWon}V – ${params.player.gamesLost}D (${params.player.winRatePercent}%)`],
      ["MEILLEURE SÉRIE", `${params.bestWinStreak} victoires d'affilée`],
      ["MEILLEUR GAIN", `+${params.bestGainDelta} Elo en 1 match`],
      ["TOURNOI", params.tournamentStageLabel ?? "En attente"],
      ["CAPOTS / GÉNÉRALES", `${params.player.capotsCount} / ${params.player.generalesCount}`],
      ["BADGES DÉBLOQUÉS", `${params.unlockedCount}`],
    ];

    let y = 850;
    for (const [label, val] of rows) {
      ctx.fillStyle = "rgba(255, 253, 248, 0.08)";
      ctx.fillRect(110, y - 62, 860, 112);
      ctx.strokeStyle = "rgba(255, 253, 248, 0.16)";
      ctx.lineWidth = 2;
      ctx.strokeRect(110, y - 62, 860, 112);
      ctx.fillStyle = "#CBBDB0";
      ctx.font = "600 30px sans-serif";
      ctx.fillText(label, 148, y);
      ctx.fillStyle = "#F7F2E8";
      ctx.font = "800 38px sans-serif";
      ctx.textAlign = "right";
      ctx.fillText(val, 932, y + 4);
      ctx.textAlign = "left";
      y += 144;
    }

    ctx.fillStyle = "rgba(232, 166, 40, 0.85)";
    ctx.font = "600 32px sans-serif";
    ctx.fillText("coincheirb-tau.vercel.app", 110, 1790);

    const url = canvas.toDataURL("image/png");
    const link = document.createElement("a");
    link.href = url;
    link.download = `recap-coincheirb-${params.player.playerKey.replace(/\s+/g, "-")}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    return true;
  } catch {
    return false;
  }
}

export function PlayerPersonalRecapModal(props: PlayerPersonalRecapModalProps) {
  const { player, history, unlockedBadges, bestDuoLabel, bestDuoElo, onClose } =
    props;
  const [slideIndex, setSlideIndex] = useState<number>(0);
  const [animatedElo, setAnimatedElo] = useState<number>(player.annualPoints);
  const [exportStatus, setExportStatus] = useState<string | null>(null);

  const stats = useMemo(() => {
    const chrono = [...history].reverse();
    let curStreak = 0;
    let bestStreak = 0;
    let bestGainDelta = 0;
    let tournamentStageLabel: string | null = null;

    for (const m of chrono) {
      if (
        m.tournamentStageLabel !== undefined &&
        m.tournamentStageLabel !== null &&
        m.tournamentStageLabel.length > 0
      ) {
        tournamentStageLabel = m.tournamentStageLabel;
      } else if (m.status === "completed" || m.status === "forfeit") {
        if (m.won) {
          curStreak += 1;
          if (curStreak > bestStreak) {
            bestStreak = curStreak;
          }
        } else {
          curStreak = 0;
        }
      }
      if (m.countsElo && m.eloDelta > bestGainDelta) {
        bestGainDelta = m.eloDelta;
      }
    }

    return { bestStreak, bestGainDelta, tournamentStageLabel };
  }, [history]);

  const archetype = useMemo(
    () => resolveArchetype({ player, bestWinStreak: stats.bestStreak }),
    [player, stats.bestStreak],
  );

  // Petit count-up rapide sur la slide 1
  useEffect(() => {
    if (slideIndex !== 0) {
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

  const goPrev = useCallback(() => {
    setSlideIndex((prev) => Math.max(0, prev - 1));
  }, []);

  const goNext = useCallback(() => {
    setSlideIndex((prev) => Math.min(3, prev + 1));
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

  const handleDownloadStory = () => {
    const ok = exportPersonalRecapPng({
      player,
      bestWinStreak: stats.bestStreak,
      bestGainDelta: stats.bestGainDelta,
      tournamentStageLabel: stats.tournamentStageLabel,
      unlockedCount: unlockedBadges.length,
      archetypeTitle: archetype.title,
    });
    if (ok) {
      setExportStatus("Image Story PNG téléchargée !");
    } else {
      setExportStatus("Export impossible sur ce navigateur.");
    }
  };

  let rankBadgeText = "En placement";
  if (player.isPlaced && player.rank > 0) {
    rankBadgeText = `#${player.rank} Annuel`;
  }

  return (
    <div
      className="pr-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Récap saison de ${player.displayName}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="pr-stage">
        <div className="pr-progress-row">
          {[0, 1, 2, 3].map((idx) => {
            let scaleX = 0;
            if (idx <= slideIndex) {
              scaleX = 1;
            }
            return (
              <div key={idx} className="pr-progress-track">
                <div
                  className="pr-progress-fill"
                  style={{ transform: `scaleX(${scaleX})` }}
                />
              </div>
            );
          })}
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginTop: "10px",
            zIndex: 3,
          }}
        >
          <span
            style={{
              fontSize: "11px",
              fontWeight: 700,
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              color: "#E8A628",
            }}
          >
            Récap · {player.displayName}
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer le récap"
            style={{
              background: "rgba(255,253,248,0.1)",
              border: "1px solid rgba(255,253,248,0.2)",
              color: "#F7F2E8",
              borderRadius: "999px",
              width: "30px",
              height: "30px",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
            }}
          >
            <XIcon size={15} />
          </button>
        </div>

        <button
          type="button"
          className="pr-tap-zone-left"
          aria-label="Slide précédente"
          onClick={goPrev}
        />
        <button
          type="button"
          className="pr-tap-zone-right"
          aria-label="Slide suivante"
          onClick={goNext}
        />

        <div className="pr-slide-body">
          {slideIndex === 0 && (
            <>
              <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                <span className="pf-meta-pill pf-meta-pill-gold" style={{ width: "fit-content", color: "#F7F2E8" }}>
                  <TrophyIcon size={13} />
                  <span>{rankBadgeText}</span>
                </span>
                <h2
                  className="font-display"
                  style={{
                    margin: 0,
                    fontSize: "48px",
                    lineHeight: 0.95,
                    textTransform: "uppercase",
                  }}
                >
                  {player.displayName}
                </h2>
              </div>

              <div style={{ marginTop: "6px" }}>
                <div
                  className="font-display tabular-nums"
                  style={{
                    fontSize: "84px",
                    fontWeight: 800,
                    lineHeight: 0.88,
                    color: "#E8A628",
                  }}
                >
                  {animatedElo}
                </div>
                <span style={{ fontSize: "13px", color: "#CBBDB0" }}>
                  Elo actuel saison 2026-2027
                </span>
              </div>

              <div className="pr-stat-box">
                <span style={{ fontSize: "13px", color: "#CBBDB0" }}>
                  Bilan total
                </span>
                <strong className="font-display tabular-nums" style={{ fontSize: "24px" }}>
                  {player.gamesWon}V – {player.gamesLost}D ({player.winRatePercent}%)
                </strong>
              </div>

              <div className="pr-stat-box">
                <span style={{ fontSize: "13px", color: "#CBBDB0" }}>
                  Matchs joués
                </span>
                <strong className="font-display tabular-nums" style={{ fontSize: "24px" }}>
                  {player.casualGames} BAR · {player.tournamentGames} Tournoi
                </strong>
              </div>
            </>
          )}

          {slideIndex === 1 && (
            <>
              <div>
                <span style={{ fontSize: "12px", color: "#E8A628", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em" }}>
                  Temps forts
                </span>
                <h2
                  className="font-display"
                  style={{ margin: "4px 0 0", fontSize: "42px", lineHeight: 0.95, textTransform: "uppercase" }}
                >
                  Tes pics de forme
                </h2>
              </div>

              <div className="pr-stat-box">
                <span style={{ fontSize: "13px", color: "#CBBDB0" }}>Plus longue série</span>
                <strong className="font-display tabular-nums" style={{ fontSize: "28px", color: "#E8A628" }}>
                  {stats.bestStreak} V
                </strong>
              </div>
              <div className="pr-stat-box">
                <span style={{ fontSize: "13px", color: "#CBBDB0" }}>Plus gros gain Elo</span>
                <strong className="font-display tabular-nums" style={{ fontSize: "28px", color: "#7DD3A2" }}>
                  +{stats.bestGainDelta}
                </strong>
              </div>
              <div className="pr-stat-box">
                <span style={{ fontSize: "13px", color: "#CBBDB0" }}>Palier tournoi</span>
                <strong className="font-display" style={{ fontSize: "22px" }}>
                  {stats.tournamentStageLabel ?? "Aucun tournoi"}
                </strong>
              </div>
              <div className="pr-stat-box">
                <span style={{ fontSize: "13px", color: "#CBBDB0" }}>Exploits spéciaux</span>
                <strong className="font-display tabular-nums" style={{ fontSize: "22px" }}>
                  {player.capotsCount} Cap · {player.generalesCount} Gén · {player.coinchesCount} Coi
                </strong>
              </div>
            </>
          )}

          {slideIndex === 2 && (
            <>
              <div>
                <span style={{ fontSize: "12px", color: "#E8A628", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em" }}>
                  Alliés &amp; Rivaux
                </span>
                <h2
                  className="font-display"
                  style={{ margin: "4px 0 0", fontSize: "42px", lineHeight: 0.95, textTransform: "uppercase" }}
                >
                  Ton écosystème
                </h2>
              </div>

              <div className="pr-stat-box">
                <span style={{ fontSize: "13px", color: "#CBBDB0" }}>Meilleur binôme</span>
                <strong style={{ fontSize: "16px", textAlign: "right" }}>
                  {player.bestPartner?.name ?? "—"}
                  {player.bestPartner !== null && ` (${player.bestPartner.wins}V)`}
                </strong>
              </div>
              {bestDuoLabel !== null && (
                <div className="pr-stat-box">
                  <span style={{ fontSize: "13px", color: "#CBBDB0" }}>Duo le + fort</span>
                  <strong style={{ fontSize: "15px", textAlign: "right" }}>
                    {bestDuoLabel}
                    {bestDuoElo !== null && ` · ${bestDuoElo}`}
                  </strong>
                </div>
              )}
              <div className="pr-stat-box">
                <span style={{ fontSize: "13px", color: "#CBBDB0" }}>Victime préférée</span>
                <strong style={{ fontSize: "16px", color: "#7DD3A2", textAlign: "right" }}>
                  {player.favoriteVictim?.name ?? "—"}
                  {player.favoriteVictim !== null && ` (${player.favoriteVictim.wins}V)`}
                </strong>
              </div>
              <div className="pr-stat-box">
                <span style={{ fontSize: "13px", color: "#CBBDB0" }}>Bête noire</span>
                <strong style={{ fontSize: "16px", color: "#F18A84", textAlign: "right" }}>
                  {player.nemesis?.name ?? "—"}
                  {player.nemesis !== null && ` (${player.nemesis.losses}D)`}
                </strong>
              </div>
            </>
          )}

          {slideIndex === 3 && (
            <>
              <div>
                <span style={{ fontSize: "12px", color: "#E8A628", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em" }}>
                  Ton style Coinch&apos;Eirb
                </span>
                <h2
                  className="font-display"
                  style={{ margin: "4px 0 0", fontSize: "40px", lineHeight: 0.96, textTransform: "uppercase", color: "#E8A628" }}
                >
                  {archetype.title}
                </h2>
                <p style={{ margin: "6px 0 0", fontSize: "13px", color: "#CBBDB0" }}>
                  {archetype.subtitle}
                </p>
              </div>

              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "12px",
                  flexWrap: "wrap",
                  padding: "10px 0",
                }}
              >
                {unlockedBadges.slice(0, 4).map((b) => (
                  <div
                    key={b.definition.id}
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      gap: "4px",
                    }}
                  >
                    <BadgeArtwork badge={b.definition} size={62} />
                    <span style={{ fontSize: "10.5px", color: "#E8DFD2" }}>
                      {b.definition.shortLabel}
                    </span>
                  </div>
                ))}
                {unlockedBadges.length === 0 && (
                  <span style={{ fontSize: "13px", color: "#CBBDB0" }}>
                    Tes prochains badges apparaîtront ici.
                  </span>
                )}
              </div>

              <div className="pr-stat-box">
                <span style={{ fontSize: "13px", color: "#CBBDB0" }}>Badges débloqués</span>
                <strong className="font-display tabular-nums" style={{ fontSize: "26px", color: "#E8A628" }}>
                  {unlockedBadges.length}
                </strong>
              </div>
            </>
          )}
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "10px",
            zIndex: 3,
          }}
        >
          {slideIndex < 3 && (
            <>
              <span style={{ fontSize: "11.5px", color: "#CBBDB0" }}>
                Slide {slideIndex + 1} / 4 · Tape à droite
              </span>
              <button
                type="button"
                className="btn btn-sm btn-primary pf-btn-tactile"
                onClick={goNext}
              >
                <span>Suivant</span>
                <ArrowRightIcon size={14} />
              </button>
            </>
          )}
          {slideIndex === 3 && (
            <div style={{ display: "flex", flexDirection: "column", gap: "6px", width: "100%" }}>
              <button
                type="button"
                className="btn btn-primary pf-btn-tactile"
                style={{ width: "100%" }}
                onClick={handleDownloadStory}
              >
                <SparklesIcon size={15} />
                <span>Télécharger en Story PNG</span>
              </button>
              {exportStatus !== null && (
                <span style={{ fontSize: "11px", color: "#E8A628", textAlign: "center" }}>
                  {exportStatus}
                </span>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
