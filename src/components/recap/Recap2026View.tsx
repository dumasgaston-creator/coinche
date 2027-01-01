"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  SparklesIcon,
  TrophyIcon,
} from "@/components/icons/Icons";
import { useClubAccount } from "@/lib/auth/use-club-account";
import { resolveCanonicalPlayerName } from "@/lib/casual/player-aliases";
import { useCasualGamesStore } from "@/lib/casual/use-casual-store";
import {
  buildPersonalRecap2026,
  buildRecap2026Dataset,
  type PersonalRecap2026,
  type Recap2026Dataset,
} from "@/lib/recap/recap-2026-engine";
import { normalizeComparisonKey } from "@/lib/security/sanitize";
import { useTournamentStore } from "@/lib/tournament/use-tournament-store";

function formatSigned(val: number): string {
  if (val > 0) {
    return `+${val}`;
  }
  return String(val);
}

function downloadCanvasPng(canvas: HTMLCanvasElement, filename: string): boolean {
  try {
    const url = canvas.toDataURL("image/png");
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    return true;
  } catch {
    return false;
  }
}

function exportClubRecap2026Png(dataset: Recap2026Dataset): boolean {
  if (typeof document === "undefined") {
    return false;
  }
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

  ctx.strokeStyle = "rgba(232, 166, 40, 0.55)";
  ctx.lineWidth = 4;
  ctx.strokeRect(56, 56, 968, 1808);

  ctx.fillStyle = "#E8A628";
  ctx.font = "700 36px sans-serif";
  ctx.fillText("COINCH'EIRB · RÉTROSPECTIVE CLUB", 110, 160);

  ctx.fillStyle = "#F7F2E8";
  ctx.font = "800 132px sans-serif";
  ctx.fillText("RÉCAP 2026", 110, 320);

  ctx.fillStyle = "#CBBDB0";
  ctx.font = "600 36px sans-serif";
  ctx.fillText(
    `${dataset.clubStats.totalMatches} matchs · ${dataset.clubStats.totalDeals} donnes · ${dataset.clubStats.uniquePlayers} joueurs`,
    110,
    395,
  );

  ctx.fillStyle = "#E8A628";
  ctx.font = "800 38px sans-serif";
  ctx.fillText("TOP 5 DE L'ANNÉE 2026", 110, 520);

  let y = 600;
  const top5 = dataset.topPlayers.slice(0, 5);
  for (let i = 0; i < top5.length; i += 1) {
    const p = top5[i];
    if (p === undefined) {
      continue;
    }
    ctx.fillStyle = "rgba(255, 253, 248, 0.08)";
    ctx.fillRect(110, y - 58, 860, 104);
    ctx.strokeStyle = "rgba(232, 166, 40, 0.35)";
    ctx.lineWidth = 2;
    ctx.strokeRect(110, y - 58, 860, 104);
    ctx.fillStyle = "#E8A628";
    ctx.font = "800 40px sans-serif";
    ctx.fillText(`#${i + 1}`, 144, y + 6);
    ctx.fillStyle = "#F7F2E8";
    ctx.font = "700 40px sans-serif";
    ctx.fillText(p.displayName, 232, y + 6);
    ctx.textAlign = "right";
    ctx.fillText(`${p.annualPoints} Elo`, 932, y + 6);
    ctx.textAlign = "left";
    y += 126;
  }

  let recY = 1280;
  ctx.fillStyle = "#E8A628";
  ctx.font = "800 36px sans-serif";
  ctx.fillText("RECORDS 2026", 110, recY);
  recY += 68;

  const lines: string[] = [];
  if (dataset.records.highestScoreMatch !== null) {
    lines.push(
      `Plus gros score : ${dataset.records.highestScoreMatch.score} pts (${dataset.records.highestScoreMatch.winnersLabel})`,
    );
  }
  if (dataset.records.longestStreakPlayer !== null) {
    lines.push(
      `Plus longue série : ${dataset.records.longestStreakPlayer.streak}V (${dataset.records.longestStreakPlayer.displayName})`,
    );
  }
  if (dataset.records.mostActivePlayer !== null) {
    lines.push(
      `Plus actif : ${dataset.records.mostActivePlayer.gamesPlayed} matchs (${dataset.records.mostActivePlayer.displayName})`,
    );
  }
  ctx.fillStyle = "#F7F2E8";
  ctx.font = "600 32px sans-serif";
  for (const line of lines) {
    ctx.fillText(line, 110, recY);
    recY += 56;
  }

  ctx.fillStyle = "rgba(232, 166, 40, 0.85)";
  ctx.font = "600 32px sans-serif";
  ctx.fillText("coincheirb-tau.vercel.app/recap-2026", 110, 1790);

  return downloadCanvasPng(canvas, "coincheirb-recap-2026-club.png");
}

function exportPersonalRecap2026Png(perso: PersonalRecap2026): boolean {
  if (typeof document === "undefined") {
    return false;
  }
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

  ctx.strokeStyle = "rgba(232, 166, 40, 0.55)";
  ctx.lineWidth = 4;
  ctx.strokeRect(56, 56, 968, 1808);

  ctx.fillStyle = "#E8A628";
  ctx.font = "700 36px sans-serif";
  ctx.fillText("COINCH'EIRB · MON RÉCAP 2026", 110, 160);

  ctx.fillStyle = "#F7F2E8";
  ctx.font = "800 100px sans-serif";
  ctx.fillText(perso.player.displayName.toUpperCase(), 110, 305);

  ctx.fillStyle = "#CBBDB0";
  ctx.font = "600 38px sans-serif";
  ctx.fillText(perso.archetypeTitle, 110, 375);

  ctx.fillStyle = "#E8A628";
  ctx.font = "800 180px sans-serif";
  ctx.fillText(`${perso.player.annualPoints}`, 110, 610);

  ctx.fillStyle = "#F7F2E8";
  ctx.font = "700 44px sans-serif";
  ctx.fillText(`ELO 2026 · ${perso.rankDisplay.toUpperCase()}`, 110, 685);

  const rows: Array<[string, string]> = [
    [
      "BILAN 2026",
      `${perso.player.gamesWon}V – ${perso.player.gamesLost}D (${perso.player.winRatePercent}%)`,
    ],
    ["MEILLEURE SÉRIE", `${perso.bestStreak} victoires d'affilée`],
    ["GOAL-AVERAGE", formatSigned(perso.player.netBalance)],
    ["CAPOTS / GÉNÉRALES", `${perso.player.capotsCount} / ${perso.player.generalesCount}`],
    ["TOURNOI", perso.tournamentStageLabel ?? "Aucun tournoi"],
    ["MEILLEUR DUO", perso.bestDuoLabel ?? "Solo"],
  ];

  let y = 845;
  for (const [label, val] of rows) {
    ctx.fillStyle = "rgba(255, 253, 248, 0.08)";
    ctx.fillRect(110, y - 62, 860, 112);
    ctx.strokeStyle = "rgba(255, 253, 248, 0.16)";
    ctx.lineWidth = 2;
    ctx.strokeRect(110, y - 62, 860, 112);
    ctx.fillStyle = "#CBBDB0";
    ctx.font = "600 28px sans-serif";
    ctx.fillText(label, 146, y);
    ctx.fillStyle = "#F7F2E8";
    ctx.font = "800 36px sans-serif";
    ctx.textAlign = "right";
    ctx.fillText(val, 932, y + 4);
    ctx.textAlign = "left";
    y += 144;
  }

  ctx.fillStyle = "rgba(232, 166, 40, 0.85)";
  ctx.font = "600 32px sans-serif";
  ctx.fillText("coincheirb-tau.vercel.app/recap-2026", 110, 1790);

  return downloadCanvasPng(
    canvas,
    `recap-2026-${perso.player.playerKey.replace(/\s+/g, "-")}.png`,
  );
}

export function Recap2026View() {
  const {
    games: casualGames,
    archivedTournaments,
    adjustments,
    playerAliases,
    hydrated,
  } = useCasualGamesStore();
  const { state: tournamentState } = useTournamentStore();
  const { account: clubAccount } = useClubAccount();

  const [manualPlayerKey, setManualPlayerKey] = useState<string>("");
  const [exportMsg, setExportMsg] = useState<string | null>(null);

  const dataset = useMemo(
    () =>
      buildRecap2026Dataset({
        casualGames,
        activeTournament: tournamentState,
        archivedTournaments,
        adjustments,
        playerAliases,
      }),
    [casualGames, tournamentState, archivedTournaments, adjustments, playerAliases],
  );

  const connectedKey = useMemo(() => {
    if (clubAccount === null) {
      return null;
    }
    return normalizeComparisonKey(
      resolveCanonicalPlayerName(clubAccount.pseudo, playerAliases),
    );
  }, [clubAccount, playerAliases]);

  const effectivePlayerKey = useMemo(() => {
    if (
      manualPlayerKey.length > 0 &&
      dataset.standings2026.some((p) => p.playerKey === manualPlayerKey)
    ) {
      return manualPlayerKey;
    }
    if (
      connectedKey !== null &&
      dataset.standings2026.some((p) => p.playerKey === connectedKey)
    ) {
      return connectedKey;
    }
    const first = dataset.standings2026[0];
    if (first !== undefined) {
      return first.playerKey;
    }
    return "";
  }, [manualPlayerKey, connectedKey, dataset.standings2026]);

  const personalRecap = useMemo(() => {
    if (effectivePlayerKey.length === 0) {
      return null;
    }
    return buildPersonalRecap2026(dataset, effectivePlayerKey);
  }, [dataset, effectivePlayerKey]);

  let maxMonthMatches = 1;
  for (const m of dataset.monthlyActivity) {
    if (m.matchesCount > maxMonthMatches) {
      maxMonthMatches = m.matchesCount;
    }
  }

  const featuredTourney = dataset.tournaments2026[0] ?? null;
  let heroPhoto = "/assets/vainqueurs/vainqueur-santa-coinche.jpg";
  let heroCaptionTitle = "Lilian & Marion";
  let heroCaptionSub = "Vainqueurs Santa Coinche 2026";
  if (featuredTourney !== null) {
    heroPhoto = featuredTourney.winnerPhotoUrl;
    heroCaptionTitle = featuredTourney.winnerPairLabel;
    heroCaptionSub = `Vainqueurs ${featuredTourney.title} · Finalistes : ${featuredTourney.finalistPairLabel}`;
  }

  const handleExportClub = () => {
    const ok = exportClubRecap2026Png(dataset);
    if (ok) {
      setExportMsg("Story Club 2026 téléchargée (PNG 1080×1920).");
    } else {
      setExportMsg("Export impossible sur ce navigateur.");
    }
  };

  const handleExportPersonal = () => {
    if (personalRecap === null) {
      return;
    }
    const ok = exportPersonalRecap2026Png(personalRecap);
    if (ok) {
      setExportMsg(`Story 2026 de ${personalRecap.player.displayName} téléchargée !`);
    } else {
      setExportMsg("Export impossible sur ce navigateur.");
    }
  };

  return (
    <div className="r26-shell">
      <div className="r26-topbar">
        <Link href="/classement" className="btn btn-sm btn-secondary r26-tactile">
          <ArrowLeftIcon size={14} />
          <span>Classement</span>
        </Link>
        <Link
          href="/classement?period=year_2027"
          className="btn btn-sm btn-secondary r26-tactile"
        >
          <span>Saison 2027</span>
          <ArrowRightIcon size={14} />
        </Link>
      </div>

      {/* HERO 8:5 */}
      <header className="r26-grid-8-5 r26-enter">
        <div className="r26-hero-copy">
          <div style={{ display: "flex", flexDirection: "column", gap: "13px" }}>
            <span className="eyebrow">
              <SparklesIcon size={13} />
              <span>Rétrospective officielle · Coinch&apos;Eirb</span>
            </span>
            <h1 className="r26-title">Récap 2026</h1>
            <p className="r26-prose">
              Tout ce qui s&apos;est joué autour du tapis en 2026 : parties au BAR,
              tournois officiels, records et ton bilan personnel prêt à partager
              en Story 9:16.
            </p>
          </div>

          <div className="r26-actions-row">
            <button
              type="button"
              className="btn btn-primary r26-tactile"
              onClick={handleExportClub}
            >
              <SparklesIcon size={15} />
              <span>Exporter Story Club 9:16</span>
            </button>
            <Link
              href="/classement?period=year_2026"
              className="btn btn-secondary r26-tactile"
            >
              <TrophyIcon size={15} />
              <span>Classement 2026 complet</span>
            </Link>
          </div>
          {exportMsg !== null && (
            <p style={{ margin: 0, fontSize: "0.85rem", fontWeight: 700, color: "var(--status-pass)" }} role="status">
              {exportMsg}
            </p>
          )}
        </div>

        <aside className="r26-hero-media">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={heroPhoto}
            alt="Champions du tournoi 2026 Coinch'Eirb"
            className="r26-hero-photo"
          />
          <div className="r26-hero-caption">
            <span className="r26-caption-kicker">Moment fort 2026</span>
            <strong className="r26-caption-title">{heroCaptionTitle}</strong>
            <span className="r26-caption-sub">{heroCaptionSub}</span>
          </div>
        </aside>
      </header>

      {/* 5 KPI CLUB 2026 */}
      <section className="r26-kpi-grid r26-enter r26-delay-1" aria-label="Chiffres clés 2026">
        <div className="r26-kpi-tile">
          <span className="r26-kpi-label">Matchs 2026</span>
          <span className="r26-kpi-value">{dataset.clubStats.totalMatches}</span>
          <span className="r26-kpi-sub">
            {dataset.clubStats.barMatches} BAR · {dataset.clubStats.tournamentMatches} tournoi
          </span>
        </div>
        <div className="r26-kpi-tile">
          <span className="r26-kpi-label">Donnes jouées</span>
          <span className="r26-kpi-value">{dataset.clubStats.totalDeals}</span>
          <span className="r26-kpi-sub">Comptabilisées en 2026</span>
        </div>
        <div className="r26-kpi-tile">
          <span className="r26-kpi-label">Joueurs actifs</span>
          <span className="r26-kpi-value">{dataset.clubStats.uniquePlayers}</span>
          <span className="r26-kpi-sub">Après fusions confirmées</span>
        </div>
        <div className="r26-kpi-tile">
          <span className="r26-kpi-label">Capots / Gén.</span>
          <span className="r26-kpi-value">
            {dataset.clubStats.capotsCount} / {dataset.clubStats.generalesCount}
          </span>
          <span className="r26-kpi-sub">Contrats majeurs</span>
        </div>
        <div className="r26-kpi-tile">
          <span className="r26-kpi-label">Coinches / Parl.</span>
          <span className="r26-kpi-value">
            {dataset.clubStats.coinchesCount} / {dataset.clubStats.parlantesCount}
          </span>
          <span className="r26-kpi-sub">Action &amp; sanctions</span>
        </div>
      </section>

      {/* TON BILAN 2026 (8:5) */}
      <section className="r26-grid-8-5-start r26-enter r26-delay-2" aria-labelledby="r26-perso-heading">
        <div className="r26-card">
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "13px", flexWrap: "wrap" }}>
            <h2 id="r26-perso-heading" className="r26-h2">
              Ton bilan 2026
            </h2>
            {dataset.standings2026.length > 0 && (
              <select
                aria-label="Choisir un joueur"
                className="r26-select"
                value={effectivePlayerKey}
                onChange={(e) => setManualPlayerKey(e.target.value)}
              >
                {dataset.standings2026.map((p) => (
                  <option key={p.playerKey} value={p.playerKey}>
                    {p.displayName} ({p.annualPoints} Elo)
                  </option>
                ))}
              </select>
            )}
          </div>

          {!hydrated && (
            <p className="r26-prose">Chargement des données 2026…</p>
          )}

          {hydrated && personalRecap === null && (
            <p className="r26-prose">
              Aucune partie 2026 trouvée pour le moment.
            </p>
          )}

          {personalRecap !== null && (
            <>
              <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                <strong className="font-display" style={{ fontSize: "1.6rem", textTransform: "uppercase", color: "var(--accent-terracotta)" }}>
                  {personalRecap.archetypeTitle}
                </strong>
                <p className="r26-prose">{personalRecap.archetypeSubtitle}</p>
              </div>

              <div className="r26-perso-stats">
                <div className="r26-stat-box">
                  <span className="r26-kpi-label">Bilan 2026</span>
                  <span className="r26-stat-val">
                    {personalRecap.player.gamesWon}V – {personalRecap.player.gamesLost}D
                  </span>
                  <span className="r26-kpi-sub">{personalRecap.player.winRatePercent}% victoires</span>
                </div>
                <div className="r26-stat-box">
                  <span className="r26-kpi-label">Meilleure série</span>
                  <span className="r26-stat-val">{personalRecap.bestStreak}V</span>
                  <span className="r26-kpi-sub">Victoires d&apos;affilée</span>
                </div>
                <div className="r26-stat-box">
                  <span className="r26-kpi-label">Goal-average</span>
                  <span className="r26-stat-val">
                    {formatSigned(personalRecap.player.netBalance)}
                  </span>
                  <span className="r26-kpi-sub">
                    {personalRecap.player.pointsScored} / {personalRecap.player.pointsConceded}
                  </span>
                </div>
                <div className="r26-stat-box">
                  <span className="r26-kpi-label">Tournoi 2026</span>
                  <span className="r26-stat-val" style={{ fontSize: "1.2rem" }}>
                    {personalRecap.tournamentStageLabel ?? "—"}
                  </span>
                  <span className="r26-kpi-sub">
                    {personalRecap.bestDuoLabel ?? "En solo"}
                  </span>
                </div>
              </div>

              <div className="r26-actions-row">
                <Link
                  href={`/joueur/${encodeURIComponent(personalRecap.player.playerKey)}`}
                  className="btn btn-sm btn-secondary r26-tactile"
                >
                  <span>Ouvrir le profil complet</span>
                  <ArrowRightIcon size={14} />
                </Link>
              </div>
            </>
          )}
        </div>

        <aside className="r26-story-preview">
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            <span className="r26-caption-kicker">Aperçu Story 9:16</span>
            <strong className="r26-caption-title">
              {personalRecap?.player.displayName ?? "Coinch'Eirb"}
            </strong>
            <span className="r26-caption-sub">
              {personalRecap?.archetypeTitle ?? "Rétrospective 2026"}
            </span>
          </div>

          <div style={{ paddingBlock: "13px" }}>
            <div className="r26-story-elo">
              {personalRecap?.player.annualPoints ?? 1000}
            </div>
            <div className="r26-caption-sub">
              Elo 2026 · {personalRecap?.rankDisplay ?? "Saison 2026"}
            </div>
          </div>

          <button
            type="button"
            className="btn btn-primary r26-tactile"
            disabled={personalRecap === null}
            onClick={handleExportPersonal}
          >
            <span>Télécharger ma Story PNG</span>
          </button>
        </aside>
      </section>

      {/* TOP 10 2026 + TOP 5 DUOS & ACTIVITE (8:5) */}
      <section className="r26-grid-8-5-start" aria-label="Podiums et activité 2026">
        <div className="r26-card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: "8px", flexWrap: "wrap" }}>
            <h2 className="r26-h2">Top 10 Individuel 2026</h2>
            <span className="r26-kpi-sub">Elo sur les matchs 2026</span>
          </div>

          <ol className="r26-rank-list">
            {dataset.topPlayers.map((p, idx) => (
              <li key={p.playerKey} className="r26-rank-row">
                <div className="r26-rank-left">
                  <span className="r26-rank-num">#{idx + 1}</span>
                  <Link
                    href={`/joueur/${encodeURIComponent(p.playerKey)}`}
                    className="r26-rank-link"
                  >
                    {p.displayName}
                  </Link>
                </div>
                <div className="r26-rank-right">
                  <span className="r26-rank-sub">
                    {p.gamesWon}V–{p.gamesLost}D
                  </span>
                  <span className="r26-rank-pts">{p.annualPoints}</span>
                </div>
              </li>
            ))}
          </ol>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "21px", minWidth: 0 }}>
          <div className="r26-card">
            <h2 className="r26-h2">Top 5 Duos 2026</h2>
            <ol className="r26-rank-list">
              {dataset.topDuos.map((d, idx) => (
                <li key={d.teamKey} className="r26-rank-row">
                  <div className="r26-rank-left">
                    <span className="r26-rank-num">#{idx + 1}</span>
                    <span style={{ fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {d.pairLabel}
                    </span>
                  </div>
                  <div className="r26-rank-right">
                    <span className="r26-rank-pts">{d.teamPoints}</span>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          <div className="r26-card">
            <h2 className="r26-h2">Rythme mensuel 2026</h2>
            <div className="r26-months-list">
              {dataset.monthlyActivity.map((m) => {
                const widthPct = Math.max(
                  10,
                  Math.round((m.matchesCount / maxMonthMatches) * 100),
                );
                return (
                  <div key={m.monthKey} className="r26-month-row">
                    <div className="r26-month-head">
                      <strong>{m.monthShortLabel}</strong>
                      <span style={{ color: "var(--ink-secondary)" }}>
                        {m.matchesCount} matchs
                        {m.leaderName !== null && ` · Leader : ${m.leaderName}`}
                      </span>
                    </div>
                    <div className="r26-month-track">
                      <div
                        className="r26-month-fill"
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* HALL OF RECORDS 2026 */}
      <section style={{ display: "flex", flexDirection: "column", gap: "13px" }} aria-labelledby="r26-records-heading">
        <h2 id="r26-records-heading" className="r26-h2">
          Hall of Records 2026
        </h2>
        <div className="r26-records-grid">
          <div className="r26-record-card">
            <span className="r26-record-label">Plus gros score</span>
            <span className="r26-record-value">
              {dataset.records.highestScoreMatch !== null &&
                `${dataset.records.highestScoreMatch.score} pts`}
              {dataset.records.highestScoreMatch === null && "—"}
            </span>
            <span className="r26-record-who">
              {dataset.records.highestScoreMatch?.winnersLabel ?? "En attente"}
            </span>
            <span className="r26-record-meta">
              {dataset.records.highestScoreMatch !== null &&
                `${dataset.records.highestScoreMatch.scoreLine} · ${dataset.records.highestScoreMatch.dateLabel}`}
            </span>
          </div>

          <div className="r26-record-card">
            <span className="r26-record-label">Plus actif</span>
            <span className="r26-record-value">
              {dataset.records.mostActivePlayer !== null &&
                `${dataset.records.mostActivePlayer.gamesPlayed} matchs`}
              {dataset.records.mostActivePlayer === null && "—"}
            </span>
            <span className="r26-record-who">
              {dataset.records.mostActivePlayer?.displayName ?? "—"}
            </span>
            <span className="r26-record-meta">BAR &amp; tournois 2026</span>
          </div>

          <div className="r26-record-card">
            <span className="r26-record-label">Meilleur winrate</span>
            <span className="r26-record-value">
              {dataset.records.bestWinRatePlayer !== null &&
                `${dataset.records.bestWinRatePlayer.winRatePercent}%`}
              {dataset.records.bestWinRatePlayer === null && "—"}
            </span>
            <span className="r26-record-who">
              {dataset.records.bestWinRatePlayer?.displayName ?? "—"}
            </span>
            <span className="r26-record-meta">
              {dataset.records.bestWinRatePlayer !== null &&
                `Sur ${dataset.records.bestWinRatePlayer.gamesPlayed} matchs (min. 3)`}
            </span>
          </div>

          <div className="r26-record-card">
            <span className="r26-record-label">Plus longue série</span>
            <span className="r26-record-value">
              {dataset.records.longestStreakPlayer !== null &&
                `${dataset.records.longestStreakPlayer.streak}V`}
              {dataset.records.longestStreakPlayer === null && "—"}
            </span>
            <span className="r26-record-who">
              {dataset.records.longestStreakPlayer?.displayName ?? "—"}
            </span>
            <span className="r26-record-meta">Victoires consécutives</span>
          </div>

          <div className="r26-record-card">
            <span className="r26-record-label">Meilleur goal-average</span>
            <span className="r26-record-value">
              {dataset.records.bestNetBalancePlayer !== null &&
                formatSigned(dataset.records.bestNetBalancePlayer.netBalance)}
              {dataset.records.bestNetBalancePlayer === null && "—"}
            </span>
            <span className="r26-record-who">
              {dataset.records.bestNetBalancePlayer?.displayName ?? "—"}
            </span>
            <span className="r26-record-meta">Différence de points</span>
          </div>

          <div className="r26-record-card">
            <span className="r26-record-label">Roi des gros contrats</span>
            <span className="r26-record-value">
              {dataset.records.mostSpecialsPlayer !== null &&
                `${dataset.records.mostSpecialsPlayer.totalSpecials}`}
              {dataset.records.mostSpecialsPlayer === null && "—"}
            </span>
            <span className="r26-record-who">
              {dataset.records.mostSpecialsPlayer?.displayName ?? "—"}
            </span>
            <span className="r26-record-meta">
              {dataset.records.mostSpecialsPlayer?.detail ?? "Capots, générales, coinches"}
            </span>
          </div>
        </div>
      </section>

      {/* CAP SUR 2027 */}
      <section className="r26-card" style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }}>
        <div>
          <h2 className="r26-h2">Cap sur 2027</h2>
          <p className="r26-prose">
            Le classement général cumule toutes les années. Tu peux aussi suivre
            uniquement la course de l&apos;année 2027 mois par mois.
          </p>
        </div>
        <div className="r26-actions-row">
          <Link href="/classement" className="btn btn-primary r26-tactile">
            <span>Général (Tout cumulé)</span>
            <ArrowRightIcon size={16} />
          </Link>
          <Link href="/classement?period=year_2027" className="btn btn-secondary r26-tactile">
            <span>Année 2027</span>
          </Link>
        </div>
      </section>
    </div>
  );
}
