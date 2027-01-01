"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  formatOptionalTeamNickname,
  formatPlayersPrimaryName,
  findUnifiedTeam,
  type UnifiedMatchRecord,
} from "@/lib/tournament/live-store";
import {
  readMyTeamIdFromStorage,
  resolveTeamMatchTimeline,
  saveMyTeamIdToStorage,
  searchTeamsByFirstName,
} from "@/lib/tournament/player-lookup";
import { useTournamentStore } from "@/lib/tournament/use-tournament-store";
import {
  ArrowRightIcon,
  ClubSuitIcon,
  CrownIcon,
  DiamondSuitIcon,
  HeartSuitIcon,
  ShieldBadgeIcon,
  SpadeSuitIcon,
  SparklesIcon,
  TableCardsIcon,
  TrophyIcon,
} from "@/components/icons/Icons";
import { useClubAccount } from "@/lib/auth/use-club-account";
import { computeCombinedAnnualLeaderboard } from "@/lib/casual/casual-store";
import { filterSeasonDataByPeriod } from "@/lib/casual/period-filter";
import { resolveCanonicalPlayerName } from "@/lib/casual/player-aliases";
import { useCasualGamesStore } from "@/lib/casual/use-casual-store";
import {
  buildPersonalRecap2026,
  buildRecap2026Dataset,
} from "@/lib/recap/recap-2026-engine";
import { normalizeComparisonKey } from "@/lib/security/sanitize";
import type { UnifiedTournamentState } from "@/lib/tournament/live-store-types";
import { ShareWebsiteBanner } from "@/components/layout/ShareWebsiteBanner";
import {
  dispatchOpenChampionsStory,
  hasSeenChampionsStory,
  markChampionsStorySeen,
} from "@/components/story/champions-story-events";

interface HomeViewProps {
  posterUrl: string;
  tournamentTitle: string;
  startTimeLabel: string;
}

function formatQuickPhaseLabel(match: UnifiedMatchRecord): string {
  if (match.phase === "pool") {
    if (match.poolLabel !== null) {
      return `${match.poolLabel} · Tour ${match.roundNumber}`;
    }
    return `Poules · Tour ${match.roundNumber}`;
  }
  if (match.phase === "round_of_16") {
    return "8e · 500 pts";
  }
  if (match.phase === "quarterfinals") {
    return "Quart · 600 pts";
  }
  if (match.phase === "semifinals") {
    return "Demi · 700 pts";
  }
  return "Finale · 1000 pts";
}

/**
 * Page d'accueil Coinch'Eirb epuree et incarnée :
 * - Hero photographique (vrai hall ENSEIRB + affiche + acces direct par prenom)
 * - Pellicule reelle des soirees Coinch'Eirb & photo des vainqueurs en temps reel
 * - Zero paragraphe bavard.
 */
export function HomeView(props: HomeViewProps) {
  const router = useRouter();
  const { state, hydrated } = useTournamentStore();
  const {
    games: casualGames,
    directory: playerDirectory,
    archivedTournaments,
    adjustments,
    playerAliases,
  } = useCasualGamesStore();
  const { account: clubAccount } = useClubAccount();
  const [firstNameQuery, setFirstNameQuery] = useState("");
  const [savedTeamId, setSavedTeamId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!hydrated) {
      return;
    }
    const stored = readMyTeamIdFromStorage();
    if (stored !== null && findUnifiedTeam(state.teams, stored) !== null) {
      setSavedTeamId(stored);
    }
  }, [hydrated, state.teams]);

  let activePosterUrl = props.posterUrl;
  let activeStart = props.startTimeLabel;
  let activePosterComment = "";
  let activeWinnerPhoto = "/assets/vainqueurs/vainqueur-santa-coinche.jpg";
  let activeWinnerCaption = "Vainqueurs Santa Coinche · Lilian & Marion";

  if (hydrated) {
    activePosterUrl = state.tournament.posterUrl;
    activeStart = `Départ ${state.tournament.startsAtLabel}`;
    if (
      state.tournament.posterComment !== undefined &&
      state.tournament.posterComment.trim().length > 0
    ) {
      activePosterComment = state.tournament.posterComment.trim();
    }
    if (state.tournament.winnerPhotoUrl !== undefined) {
      activeWinnerPhoto = state.tournament.winnerPhotoUrl;
    }
    if (state.tournament.winnerPhotoCaption !== undefined) {
      activeWinnerCaption = state.tournament.winnerPhotoCaption;
    }
  }

  // Ouvre la Story Champions automatiquement 1 seule fois par appareil (persiste en localStorage)
  useEffect(() => {
    if (!hydrated) {
      return;
    }
    if (!hasSeenChampionsStory(activeWinnerPhoto)) {
      markChampionsStorySeen(activeWinnerPhoto);
      dispatchOpenChampionsStory();
    }
  }, [hydrated, activeWinnerPhoto]);

  const matchingCandidates = useMemo(() => {
    if (!hydrated || firstNameQuery.trim().length < 1) {
      return [];
    }
    return searchTeamsByFirstName(state.teams, firstNameQuery).slice(0, 5);
  }, [hydrated, state.teams, firstNameQuery]);

  const savedTeam = useMemo(() => {
    if (!hydrated || savedTeamId === null) {
      return null;
    }
    return findUnifiedTeam(state.teams, savedTeamId);
  }, [hydrated, savedTeamId, state.teams]);

  const savedTimeline = useMemo(() => {
    if (savedTeam === null) {
      return null;
    }
    return resolveTeamMatchTimeline(savedTeam.id, state.matches, state.teams);
  }, [savedTeam, state.matches, state.teams]);

  function openTeamDirectly(teamId: string) {
    saveMyTeamIdToStorage(teamId);
    const timeline = resolveTeamMatchTimeline(
      teamId,
      state.matches,
      state.teams,
    );
    if (timeline.currentMatch !== null) {
      router.push(
        `/ma-table?team=${encodeURIComponent(teamId)}&match=${encodeURIComponent(timeline.currentMatch.id)}`,
      );
      return;
    }
    router.push(`/ma-table?team=${encodeURIComponent(teamId)}`);
  }

  function handleQuickAccess(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleaned = firstNameQuery.trim();
    if (cleaned.length < 1) {
      setFormError("Tape ton prénom.");
      return;
    }
    setFormError(null);

    if (/^[0-9]+$/.test(cleaned)) {
      router.push(`/ma-table?table=${encodeURIComponent(cleaned)}`);
      return;
    }

    const matches = searchTeamsByFirstName(state.teams, cleaned);
    if (matches.length === 1 && matches[0] !== undefined) {
      openTeamDirectly(matches[0].team.id);
      return;
    }
    if (matches.length > 1) {
      setFormError("Clique sur ton binôme ci-dessous.");
      return;
    }

    setFormError(`Prénom introuvable : "${cleaned}".`);
  }

  let savedTeamPlayers = "";
  let savedOpponentText = "";
  if (savedTeam !== null) {
    savedTeamPlayers = formatPlayersPrimaryName(
      savedTeam.player1Name,
      savedTeam.player2Name,
    );
    if (savedTimeline !== null && savedTimeline.currentMatch !== null) {
      let oppLabel = "À déterminer";
      if (savedTimeline.opponent !== null) {
        oppLabel = formatPlayersPrimaryName(
          savedTimeline.opponent.player1Name,
          savedTimeline.opponent.player2Name,
        );
      }
      savedOpponentText = `Table ${savedTimeline.currentMatch.tableNumber ?? "–"} · vs ${oppLabel}`;
    }
  }

  let contactMetaLabel = "Tournoi en direct";
  if (hydrated) {
    contactMetaLabel = `${state.teams.length} binômes inscrits`;
  }

  const activeTournamentTitle = useMemo(() => {
    if (!hydrated) {
      return props.tournamentTitle;
    }
    return state.tournament.title;
  }, [hydrated, props.tournamentTitle, state.tournament.title]);

  // Donnees du grand bandeau Recap 2026 + Course 2027 + Leader Toute la vie
  const spotlightData = useMemo(() => {
    const archivedSnapshots: UnifiedTournamentState[] = [];
    for (const arch of archivedTournaments) {
      if (arch.snapshotState !== undefined && arch.snapshotState !== null) {
        archivedSnapshots.push(arch.snapshotState);
      }
    }

    const recap2026 = buildRecap2026Dataset({
      casualGames,
      activeTournament: state,
      archivedTournaments,
      adjustments,
      playerAliases,
    });

    let myKey: string | null = null;
    if (clubAccount !== null) {
      myKey = normalizeComparisonKey(
        resolveCanonicalPlayerName(clubAccount.pseudo, playerAliases),
      );
    }

    let featured2026Key = "";
    let isOwn2026 = false;
    if (
      myKey !== null &&
      recap2026.standings2026.some((p) => p.playerKey === myKey)
    ) {
      featured2026Key = myKey;
      isOwn2026 = true;
    } else if (recap2026.standings2026[0] !== undefined) {
      featured2026Key = recap2026.standings2026[0].playerKey;
    }

    let featured2026 = null;
    if (featured2026Key.length > 0) {
      featured2026 = buildPersonalRecap2026(recap2026, featured2026Key);
    }

    // Course 2027
    const data2027 = filterSeasonDataByPeriod({
      casualGames,
      activeTournament: state,
      archivedSnapshots,
      directory: playerDirectory,
      adjustments,
      period: "year_2027",
    });
    const board2027 = computeCombinedAnnualLeaderboard(
      data2027.casualGames,
      data2027.activeTournament,
      [],
      data2027.archivedSnapshots,
      playerAliases,
    ).filter((p) => p.gamesPlayed > 0);
    const top2027 = board2027.slice(0, 3);

    // Leader Toute la vie
    const boardAllTime = computeCombinedAnnualLeaderboard(
      casualGames,
      state,
      playerDirectory,
      archivedSnapshots,
      playerAliases,
    );
    let leaderAllTime = boardAllTime.find((p) => p.isPlaced && p.rank === 1) ?? null;
    if (leaderAllTime === null && boardAllTime[0] !== undefined && boardAllTime[0].gamesPlayed > 0) {
      leaderAllTime = boardAllTime[0];
    }

    return {
      recap2026,
      featured2026,
      isOwn2026,
      top2027,
      leaderAllTime,
    };
  }, [
    casualGames,
    state,
    archivedTournaments,
    adjustments,
    playerAliases,
    playerDirectory,
    clubAccount,
  ]);

  const tournamentNewsData = useMemo(() => {
    if (!hydrated || state.teams.length === 0) {
      return null;
    }

    const finalMatch =
      state.matches.find((m) => m.phase === "final") ?? null;
    let statusBadgeText = "EN DIRECT · TOURNOI";
    let statusBadgeBg = "rgba(232, 166, 40, 0.16)";
    let statusBadgeColor = "#a64622";

    if (
      finalMatch !== null &&
      (finalMatch.status === "completed" || finalMatch.status === "forfeit") &&
      finalMatch.winnerTeamId !== null
    ) {
      statusBadgeText = "TOURNOI TERMINÉ · RÉSULTATS";
      statusBadgeBg = "rgba(45, 125, 78, 0.14)";
      statusBadgeColor = "#2d7d4e";
    } else if (state.tournament.status === "final") {
      statusBadgeText = "EN DIRECT · GRANDE FINALE";
    } else if (
      state.tournament.status === "semifinals" ||
      state.tournament.status === "quarterfinals" ||
      state.tournament.status === "round_of_16"
    ) {
      statusBadgeText = "EN DIRECT · PHASE FINALE";
    } else if (state.tournament.status === "pools") {
      statusBadgeText = "EN DIRECT · POULES";
    }

    let headlineMatch: {
      stageLabel: string;
      teamALabel: string;
      teamBLabel: string;
      scoreA: number;
      scoreB: number;
      statusLabel: string;
      winnerSide: "A" | "B" | null;
    } | null = null;

    if (finalMatch !== null) {
      const teamA = findUnifiedTeam(state.teams, finalMatch.teamAId);
      const teamB = findUnifiedTeam(state.teams, finalMatch.teamBId);
      let teamALabel = "Finaliste 1";
      let teamBLabel = "Finaliste 2";
      if (teamA !== null) {
        teamALabel = formatPlayersPrimaryName(
          teamA.player1Name,
          teamA.player2Name,
        );
      }
      if (teamB !== null) {
        teamBLabel = formatPlayersPrimaryName(
          teamB.player1Name,
          teamB.player2Name,
        );
      }
      let statusLabel = `Table ${finalMatch.tableNumber ?? 1} · Objectif 1000 pts`;
      let winnerSide: "A" | "B" | null = null;
      if (
        finalMatch.status === "completed" ||
        finalMatch.status === "forfeit"
      ) {
        if (finalMatch.winnerTeamId === finalMatch.teamAId) {
          winnerSide = "A";
          statusLabel = `Champions : ${teamALabel}`;
        } else if (finalMatch.winnerTeamId === finalMatch.teamBId) {
          winnerSide = "B";
          statusLabel = `Champions : ${teamBLabel}`;
        }
      }
      headlineMatch = {
        stageLabel: "GRANDE FINALE · 1000 PTS",
        teamALabel,
        teamBLabel,
        scoreA: finalMatch.scoreTeamA,
        scoreB: finalMatch.scoreTeamB,
        statusLabel,
        winnerSide,
      };
    }

    const recentMatches: Array<{
      id: string;
      phaseLabel: string;
      teamALabel: string;
      teamBLabel: string;
      scoreA: number;
      scoreB: number;
      winnerSide: "A" | "B" | null;
    }> = [];

    const koOrder: ReadonlyArray<UnifiedMatchRecord["phase"]> = [
      "semifinals",
      "quarterfinals",
      "round_of_16",
      "pool",
    ];

    for (const ph of koOrder) {
      for (const m of state.matches) {
        if (m.phase !== ph) {
          continue;
        }
        if (m.status !== "completed" && m.status !== "forfeit" && m.status !== "in_progress") {
          continue;
        }
        const tA = findUnifiedTeam(state.teams, m.teamAId);
        const tB = findUnifiedTeam(state.teams, m.teamBId);
        if (tA === null || tB === null) {
          continue;
        }
        let winSide: "A" | "B" | null = null;
        if (m.winnerTeamId === m.teamAId) {
          winSide = "A";
        } else if (m.winnerTeamId === m.teamBId) {
          winSide = "B";
        }
        recentMatches.push({
          id: m.id,
          phaseLabel: formatQuickPhaseLabel(m),
          teamALabel: formatPlayersPrimaryName(tA.player1Name, tA.player2Name),
          teamBLabel: formatPlayersPrimaryName(tB.player1Name, tB.player2Name),
          scoreA: m.scoreTeamA,
          scoreB: m.scoreTeamB,
          winnerSide: winSide,
        });
        if (recentMatches.length >= 4) {
          break;
        }
      }
      if (recentMatches.length >= 4) {
        break;
      }
    }

    return {
      statusBadgeText,
      statusBadgeBg,
      statusBadgeColor,
      teamsCount: state.teams.length,
      poolsCount: state.pools.length,
      headlineMatch,
      recentMatches,
    };
  }, [hydrated, state]);

  return (
    <div className="container-home">
      {/* HERO ÉDITORIAL PHOTOGRAPHIQUE */}
      <section className="home-editorial-hero" aria-labelledby="home-hero-title">
        <div className="home-hero-bg-wrap" aria-hidden="true">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/assets/media/soiree-atrium-nuit.jpg"
            alt=""
            className="home-hero-bg-img"
          />
          <div className="home-hero-bg-scrim" />
        </div>

        <div className="home-editorial-inner">
          <div className="home-editorial-left">
            <div className="home-brand-stamp">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/assets/media/logo-abeilles.jpg"
                alt="Logo abeilles Coinch'Eirb"
                className="home-brand-crest"
              />
              <div style={{ display: "flex", flexDirection: "column", gap: "3px" }}>
                <span className="home-brand-kicker">
                  ENSEIRB-MATMECA · AU BAR · {activeStart}
                </span>
                <span
                  className="suits-strip"
                  aria-hidden="true"
                  style={{ color: "#e8a628" }}
                >
                  <SpadeSuitIcon size={11} />
                  <HeartSuitIcon size={11} />
                  <DiamondSuitIcon size={11} />
                  <ClubSuitIcon size={11} />
                </span>
              </div>
            </div>

            <h1 id="home-hero-title" className="home-editorial-title">
              COINCH&apos;EIRB
            </h1>

            {savedTeam !== null && (
              <button
                type="button"
                className="home-resume-strip"
                onClick={() => openTeamDirectly(savedTeam.id)}
              >
                <div style={{ minWidth: 0, textAlign: "left" }}>
                  <span className="home-resume-label">Reprendre ma table</span>
                  <strong className="home-resume-players">
                    {savedTeamPlayers}
                  </strong>
                  {savedOpponentText.length > 0 && (
                    <span className="home-resume-sub">{savedOpponentText}</span>
                  )}
                </div>
                <ArrowRightIcon size={18} />
              </button>
            )}

            {hydrated && state.teams.length > 0 && (
              <form
                className="home-firstname-form"
                onSubmit={handleQuickAccess}
                noValidate
              >
                <label
                  htmlFor="quick-team-input"
                  className="home-firstname-label"
                >
                  Tournoi en cours · Tape ton prénom pour rejoindre ta table
                </label>
                <div className="home-quick-row">
                  <input
                    id="quick-team-input"
                    type="text"
                    className="home-firstname-input"
                    placeholder="Marque ton prénom ici"
                    value={firstNameQuery}
                    onChange={(event) => {
                      setFirstNameQuery(event.target.value);
                      if (formError !== null) {
                        setFormError(null);
                      }
                    }}
                    maxLength={60}
                    autoComplete="given-name"
                  />
                  <button type="submit" className="btn btn-primary">
                    Go
                  </button>
                </div>

                {matchingCandidates.length > 0 && (
                  <div className="home-suggestions-list" role="listbox">
                    {matchingCandidates.map((cand) => {
                      const timeline = resolveTeamMatchTimeline(
                        cand.team.id,
                        state.matches,
                        state.teams,
                      );
                      let matchSummary = "En attente du tirage";
                      if (timeline.currentMatch !== null) {
                        let oppName = "À déterminer";
                        if (timeline.opponent !== null) {
                          oppName = formatPlayersPrimaryName(
                            timeline.opponent.player1Name,
                            timeline.opponent.player2Name,
                          );
                        }
                        matchSummary = `T${timeline.currentMatch.tableNumber ?? "–"} · vs ${oppName} (${formatQuickPhaseLabel(timeline.currentMatch)})`;
                      }

                      return (
                        <button
                          key={cand.team.id}
                          type="button"
                          className="home-suggestion-item"
                          onClick={() => openTeamDirectly(cand.team.id)}
                        >
                          <div style={{ minWidth: 0 }}>
                            <div className="home-suggestion-players">
                              {cand.playersPrimary}
                            </div>
                            {cand.nickname !== null && (
                              <div className="home-suggestion-nick">
                                « {cand.nickname} »
                              </div>
                            )}
                            <div className="home-suggestion-meta">
                              {matchSummary}
                            </div>
                          </div>
                          <ArrowRightIcon size={16} />
                        </button>
                      );
                    })}
                  </div>
                )}

                {formError !== null && (
                  <p className="home-firstname-error" role="alert">
                    {formError}
                  </p>
                )}
              </form>
            )}

            <nav className="home-minimal-links" aria-label="Accès rapides">
              <Link href="/ma-table" className="home-nav-primary">
                <TableCardsIcon size={16} />
                <span>Ma table (Au BAR)</span>
              </Link>
              <Link href="/classement" className="home-nav-ghost">
                <TrophyIcon size={15} />
                <span>Classement &amp; Podium</span>
              </Link>
              <Link href="/badges" className="home-nav-ghost">
                <ShieldBadgeIcon size={15} />
                <span>Trophées &amp; Badges</span>
              </Link>
              <Link href="/regles" className="home-nav-ghost">
                <span>Règles</span>
              </Link>
            </nav>
          </div>

          <figure className="home-poster-card">
            <div className="home-poster-img-wrap">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={activePosterUrl}
                alt="Affiche de la soirée Coinch'Eirb"
                className="home-poster-img"
              />
            </div>
            {activePosterComment.length > 0 && (
              <figcaption
                style={{
                  padding: "10px 12px",
                  fontSize: "13px",
                  fontWeight: 600,
                  color: "var(--text-primary)",
                  borderTop: "1px solid var(--border-subtle)",
                }}
              >
                {activePosterComment}
              </figcaption>
            )}
          </figure>
        </div>
      </section>

      {/* GRAND BANDEAU RÉCAP 2026 & COURSE 2027 */}
      <section className="home-spotlight-card" aria-label="Récap 2026 et Course 2027">
        <div className="home-spotlight-left">
          <div className="home-spotlight-kicker-row">
            <span className="eyebrow">
              <SparklesIcon size={13} />
              <span>Bilan 2026 · Stories</span>
            </span>
          </div>

          <h2 className="home-spotlight-title">
            {spotlightData.isOwn2026 && "Ton Récap 2026"}
            {!spotlightData.isOwn2026 && "Récap 2026 & Stories"}
          </h2>

          {spotlightData.featured2026 !== null && (
            <div className="home-spotlight-highlight">
              <div style={{ display: "flex", flexDirection: "column", gap: "2px", minWidth: 0 }}>
                <span className="home-spotlight-label">
                  {spotlightData.isOwn2026 && `${spotlightData.featured2026.rankDisplay} · ${spotlightData.featured2026.archetypeTitle}`}
                  {!spotlightData.isOwn2026 && "#1 de 2026"}
                </span>
                <strong className="home-spotlight-player">
                  {spotlightData.featured2026.player.displayName}
                </strong>
                <span className="home-spotlight-meta">
                  {spotlightData.featured2026.player.gamesWon}V –{" "}
                  {spotlightData.featured2026.player.gamesLost}D ·{" "}
                  {spotlightData.recap2026.clubStats.totalMatches} matchs joués au club
                </span>
              </div>
              <div className="home-spotlight-elo tabular-nums">
                {spotlightData.featured2026.player.annualPoints}
                <span>Elo</span>
              </div>
            </div>
          )}

          <div className="home-spotlight-actions">
            {spotlightData.featured2026 !== null && (
              <Link
                href={`/recap-2026?player=${encodeURIComponent(spotlightData.featured2026.player.playerKey)}&story=1`}
                className="btn btn-primary"
              >
                <SparklesIcon size={15} />
                <span>
                  {spotlightData.isOwn2026 && "Lancer ma Story"}
                  {!spotlightData.isOwn2026 && "Voir les Stories 2026"}
                </span>
              </Link>
            )}
            <Link href="/recap-2026" className="btn btn-secondary">
              <span>Records &amp; podiums 2026</span>
              <ArrowRightIcon size={15} />
            </Link>
          </div>
        </div>

        <div className="home-spotlight-right">
          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
              <span className="home-spotlight-felt-kicker">
                <CrownIcon size={13} />
                <span>Course 2027</span>
              </span>
              <span className="home-spotlight-felt-chip">Base 1000</span>
            </div>

            {spotlightData.top2027.length > 0 && spotlightData.top2027[0] !== undefined && (
              <>
                <div className="home-spotlight-leader27">
                  <span className="home-spotlight-felt-sub">Premier de 2027</span>
                  <div className="home-spotlight-leader27-row">
                    <strong>{spotlightData.top2027[0].displayName}</strong>
                    <span className="tabular-nums">
                      {spotlightData.top2027[0].annualPoints} Elo
                    </span>
                  </div>
                  <span className="home-spotlight-felt-sub tabular-nums">
                    {spotlightData.top2027[0].gamesWon}V – {spotlightData.top2027[0].gamesLost}D
                  </span>
                </div>

                {spotlightData.top2027.length > 1 && (
                  <div className="home-spotlight-mini-list">
                    {spotlightData.top2027.slice(1).map((p, idx) => (
                      <div key={p.playerKey} className="home-spotlight-mini-row">
                        <span>
                          #{idx + 2} {p.displayName}
                        </span>
                        <span className="tabular-nums">{p.annualPoints}</span>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}

            {spotlightData.top2027.length === 0 && (
              <div className="home-spotlight-leader27">
                <span className="home-spotlight-felt-sub">Premier de 2027</span>
                <strong style={{ fontSize: "1.35rem", lineHeight: 1.05, textTransform: "uppercase" }} className="font-display">
                  Place à prendre
                </strong>
                <span className="home-spotlight-felt-sub">
                  Tous les joueurs repartent à 1000 Elo cette année.
                </span>
              </div>
            )}
          </div>

          <div className="home-spotlight-felt-foot">
            {spotlightData.leaderAllTime !== null && (
              <div className="home-spotlight-mini-row">
                <span style={{ color: "#cbbeb0" }}>Toute la vie · #1</span>
                <strong className="tabular-nums" style={{ color: "#f6cf59" }}>
                  {spotlightData.leaderAllTime.displayName} ({spotlightData.leaderAllTime.annualPoints})
                </strong>
              </div>
            )}
            <Link href="/classement" className="home-spotlight-felt-link">
              <span>Voir le classement 2027</span>
              <ArrowRightIcon size={14} />
            </Link>
          </div>
        </div>
      </section>

      {/* DERNIÈRES ACTUALITÉS & TOURNOI EN DIRECT */}
      {tournamentNewsData !== null && (
        <section
          className="card-ruled"
          aria-labelledby="home-news-title"
          style={{
            padding: "16px 18px",
            display: "flex",
            flexDirection: "column",
            gap: "14px",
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
            <div style={{ display: "flex", flexDirection: "column", gap: "3px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                <span
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "5px",
                    padding: "3px 9px",
                    borderRadius: "999px",
                    fontSize: "10.5px",
                    fontWeight: 800,
                    letterSpacing: "0.06em",
                    textTransform: "uppercase",
                    backgroundColor: tournamentNewsData.statusBadgeBg,
                    color: tournamentNewsData.statusBadgeColor,
                  }}
                >
                  <TrophyIcon size={12} />
                  <span>{tournamentNewsData.statusBadgeText}</span>
                </span>
                <span
                  className="tabular-nums"
                  style={{
                    fontSize: "11.5px",
                    fontWeight: 600,
                    color: "var(--ink-muted)",
                  }}
                >
                  {tournamentNewsData.teamsCount} équipes ·{" "}
                  {tournamentNewsData.poolsCount} poules
                </span>
              </div>

              <h2
                id="home-news-title"
                className="font-display"
                style={{
                  margin: 0,
                  fontSize: "clamp(20px, 3.6vw, 26px)",
                  fontWeight: 800,
                  textTransform: "uppercase",
                  letterSpacing: "0.01em",
                  color: "var(--ink-primary)",
                }}
              >
                Dernières actualités · « {activeTournamentTitle} »
              </h2>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
              <Link
                href="/classement?tab=tournament&sub=bracket"
                className="btn btn-primary"
                style={{ minHeight: "36px", padding: "6px 13px", fontSize: "12.5px" }}
              >
                <TrophyIcon size={14} />
                <span>Arbre &amp; Tournoi</span>
              </Link>
              <Link
                href="/classement?tab=tournament&sub=pools"
                className="btn btn-secondary"
                style={{ minHeight: "36px", padding: "6px 12px", fontSize: "12.5px" }}
              >
                <span>Voir les Poules</span>
              </Link>
            </div>
          </div>

          {tournamentNewsData.headlineMatch !== null && (
            <div
              style={{
                padding: "12px 14px",
                borderRadius: "10px",
                border: "1.5px solid rgba(232, 166, 40, 0.45)",
                background: "rgba(232, 166, 40, 0.08)",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "12px",
                flexWrap: "wrap",
              }}
            >
              <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
                <span
                  style={{
                    fontSize: "10.5px",
                    fontWeight: 800,
                    letterSpacing: "0.07em",
                    textTransform: "uppercase",
                    color: "#a64622",
                  }}
                >
                  {tournamentNewsData.headlineMatch.stageLabel} ·{" "}
                  {tournamentNewsData.headlineMatch.statusLabel}
                </span>
                <div
                  className="font-display"
                  style={{
                    fontSize: "19px",
                    fontWeight: 800,
                    color: "var(--ink-primary)",
                  }}
                >
                  <span>{tournamentNewsData.headlineMatch.teamALabel}</span>
                  <span
                    style={{
                      margin: "0 8px",
                      fontSize: "14px",
                      color: "var(--ink-muted)",
                    }}
                  >
                    VS
                  </span>
                  <span>{tournamentNewsData.headlineMatch.teamBLabel}</span>
                </div>
              </div>

              <div
                className="font-display tabular-nums"
                style={{
                  fontSize: "24px",
                  fontWeight: 800,
                  padding: "4px 12px",
                  borderRadius: "8px",
                  backgroundColor: "var(--bg-card)",
                  border: "1px solid var(--border-subtle)",
                }}
              >
                {tournamentNewsData.headlineMatch.scoreA} –{" "}
                {tournamentNewsData.headlineMatch.scoreB}
              </div>
            </div>
          )}

          {tournamentNewsData.recentMatches.length > 0 && (
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
                gap: "8px",
              }}
            >
              {tournamentNewsData.recentMatches.map((rm) => (
                <Link
                  key={rm.id}
                  href="/classement?tab=tournament&sub=bracket"
                  style={{
                    padding: "9px 11px",
                    borderRadius: "8px",
                    border: "1px solid var(--border-subtle)",
                    backgroundColor: "var(--bg-elevated)",
                    textDecoration: "none",
                    color: "inherit",
                    display: "flex",
                    flexDirection: "column",
                    gap: "4px",
                  }}
                >
                  <span
                    style={{
                      fontSize: "10px",
                      fontWeight: 800,
                      letterSpacing: "0.06em",
                      textTransform: "uppercase",
                      color: "var(--ink-muted)",
                    }}
                  >
                    {rm.phaseLabel}
                  </span>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "8px",
                      fontSize: "13px",
                      fontWeight: 700,
                    }}
                  >
                    <span
                      style={{
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {rm.teamALabel} vs {rm.teamBLabel}
                    </span>
                    <strong
                      className="font-display tabular-nums"
                      style={{ fontSize: "15px", flexShrink: 0 }}
                    >
                      {rm.scoreA}–{rm.scoreB}
                    </strong>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>
      )}

      {/* PLANCHE-CONTACT ÉPURÉE (3 PHOTOS CLÉS) */}
      <div className="home-contact-header">
        <h2 className="home-contact-title">Au BAR</h2>
        <span className="home-contact-meta">{contactMetaLabel}</span>
      </div>

      <section className="home-photo-wall" aria-label="Ambiance et vainqueurs">
        <figure className="home-photo-tile home-photo-winner">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={activeWinnerPhoto}
            alt={activeWinnerCaption}
            className="home-photo-img"
          />
          <figcaption className="home-photo-cap" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: "8px" }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
              <span className="home-photo-num">N°01</span>
              <TrophyIcon size={14} />
              <span>{activeWinnerCaption}</span>
            </span>
            <button
              type="button"
              onClick={() => dispatchOpenChampionsStory()}
              style={{
                backgroundColor: "#E8A628",
                color: "#161210",
                border: "none",
                borderRadius: "999px",
                padding: "4px 10px",
                fontSize: "11px",
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              Voir la story
            </button>
          </figcaption>
        </figure>

        <figure className="home-photo-tile">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/assets/media/soiree-foyer-bar.jpg"
            alt="Soirée coinche au BAR de l'ENSEIRB-MATMECA"
            className="home-photo-img"
          />
          <figcaption className="home-photo-cap">
            <span className="home-photo-num">N°02</span>
            <span>Au BAR</span>
          </figcaption>
        </figure>

        <figure className="home-photo-tile">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/assets/media/soiree-table-cartes.jpg"
            alt="Table en jeu durant le tournoi Coinch'Eirb"
            className="home-photo-img"
          />
          <figcaption className="home-photo-cap">
            <span className="home-photo-num">N°03</span>
            <span>5 donnes · Sans pitié</span>
          </figcaption>
        </figure>
      </section>

      {/* PARTAGE DISCRET EN BAS DE PAGE */}
      <div style={{ marginTop: "16px", marginBottom: "8px" }}>
        <ShareWebsiteBanner compact />
      </div>
    </div>
  );
}
