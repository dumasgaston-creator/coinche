"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import gsap from "gsap";
import { BadgeArtwork } from "@/components/badges/BadgeArtwork";
import { ArrowRightIcon, CrownIcon, TrophyIcon } from "@/components/icons/Icons";
import { prefersReducedMotion } from "@/components/live/gsap-plugins";
import { PUBLIC_BADGES_COUNT, findBadgeById, type BadgeDefinition } from "@/lib/badges/badges-catalog";
import { computeCombinedAnnualLeaderboard } from "@/lib/casual/casual-store";
import { useCasualGamesStore } from "@/lib/casual/use-casual-store";
import type { UnifiedTournamentState } from "@/lib/tournament/live-store-types";
import { SANTA_COINCHE_ARCHIVED_TOURNAMENT } from "@/lib/tournament/santa-coinche-archive";
import { useTournamentStore } from "@/lib/tournament/use-tournament-store";

interface BracketMiniMatch {
  id: string;
  teamA: string;
  teamB: string;
  scoreLabel: string;
  winnerSide: "a" | "b";
  isChampionPath: boolean;
}

// Extrait les vrais quarts, demis et finale de l'archive Santa Coinche
function extractSantaKnockout() {
  const snap = SANTA_COINCHE_ARCHIVED_TOURNAMENT.snapshotState;
  if (snap === undefined) {
    return {
      qfs: [] as BracketMiniMatch[],
      sfs: [] as BracketMiniMatch[],
      finalMatch: null as BracketMiniMatch | null,
    };
  }
  const nameById = new Map<string, string>();
  for (const team of snap.teams) {
    const label = `${team.player1Name} / ${team.player2Name}`;
    nameById.set(team.id, label);
  }

  const championId = "team-09-582";
  const toMini = (m: (typeof snap.matches)[number]): BracketMiniMatch => {
    const teamA = nameById.get(m.teamAId ?? "") ?? "TBD";
    const teamB = nameById.get(m.teamBId ?? "") ?? "TBD";
    let winnerSide: "a" | "b" = "a";
    if (m.winnerTeamId === m.teamBId) {
      winnerSide = "b";
    }
    let scoreLabel = `${m.scoreTeamA} – ${m.scoreTeamB}`;
    if (m.status === "forfeit") {
      scoreLabel = "Forfait";
    } else if (m.scoreTeamA === 0 && m.scoreTeamB === 0) {
      scoreLabel = "Victoire";
    }
    const isChampionPath = m.teamAId === championId || m.teamBId === championId;
    return {
      id: m.id,
      teamA,
      teamB,
      scoreLabel,
      winnerSide,
      isChampionPath,
    };
  };

  const qfs: BracketMiniMatch[] = [];
  const sfs: BracketMiniMatch[] = [];
  let finalMatch: BracketMiniMatch | null = null;

  for (const m of snap.matches) {
    if (m.phase === "quarterfinals") {
      qfs.push(toMini(m));
    } else if (m.phase === "semifinals") {
      sfs.push(toMini(m));
    } else if (m.phase === "final") {
      finalMatch = toMini(m);
    }
  }

  return { qfs, sfs, finalMatch };
}

export interface WrappedSlideCommonProps {
  onClose?: () => void;
  runKey: number;
}

// SLIDE 2 : Parcours Santa Coinche (Quarts -> Demis -> Finale en keyframes GPU)
export function WrappedBracketSlide(props: WrappedSlideCommonProps) {
  const { qfs, sfs, finalMatch } = useMemo(() => extractSantaKnockout(), []);

  return (
    <div key={`bracket-${props.runKey}`} className="ws-slide-body">
      <div className="ws-header-block ws-anim-in" style={{ animationDelay: "40ms" }}>
        <span className="ws-eyebrow">
          Santa Coinche · 15 équipes · 68 donnes
        </span>
        <h2 className="ws-title">
          La route du titre
        </h2>
      </div>

      <div className="ws-bracket-stack">
        <div className="ws-tier-label">Quarts de finale</div>
        <div className="ws-qf-grid">
          {qfs.map((m, idx) => (
            <div
              key={m.id}
              className="ws-match-card ws-anim-card"
              data-champ={String(m.isChampionPath)}
              style={{ animationDelay: `${140 + idx * 75}ms` }}
            >
              <div className="ws-match-row" data-win={String(m.winnerSide === "a")}>
                <span>{m.teamA}</span>
              </div>
              <div className="ws-match-row" data-win={String(m.winnerSide === "b")}>
                <span>{m.teamB}</span>
              </div>
              <div className="ws-match-score tabular-nums">{m.scoreLabel}</div>
            </div>
          ))}
        </div>

        <div className="ws-tier-label">Demi-finales</div>
        <div className="ws-sf-grid">
          {sfs.map((m, idx) => (
            <div
              key={m.id}
              className="ws-match-card ws-anim-card"
              data-champ={String(m.isChampionPath)}
              style={{ animationDelay: `${480 + idx * 95}ms` }}
            >
              <div className="ws-match-row" data-win={String(m.winnerSide === "a")}>
                <span>{m.teamA}</span>
              </div>
              <div className="ws-match-row" data-win={String(m.winnerSide === "b")}>
                <span>{m.teamB}</span>
              </div>
              <div className="ws-match-score tabular-nums">{m.scoreLabel}</div>
            </div>
          ))}
        </div>

        {finalMatch !== null && (
          <>
            <div className="ws-tier-label" style={{ color: "#E8A628" }}>
              Grande Finale
            </div>
            <div
              className="ws-final-card ws-anim-slam"
              style={{ animationDelay: "720ms" }}
            >
              <div className="ws-final-badge">
                <TrophyIcon size={14} />
                <span>Vainqueurs Santa Coinche</span>
              </div>
              <div className="ws-final-winner">Marion &amp; Lilian</div>
              <div className="ws-final-sub">
                Finale gagnée face à {finalMatch.teamA}
              </div>
            </div>
          </>
        )}
      </div>

      <Link
        href="/classement"
        className="cs-ranking-link ws-cta-link"
        onClick={(e) => {
          e.stopPropagation();
          if (props.onClose !== undefined) {
            props.onClose();
          }
        }}
      >
        <span>Voir l&apos;archive complète du tournoi</span>
        <ArrowRightIcon size={16} />
      </Link>
    </div>
  );
}

// SLIDE 3 : Top 5 Classement General Elo en direct (barres GPU scaleX + roll-up)
export function WrappedLeaderboardSlide(props: WrappedSlideCommonProps) {
  const { games, directory, archivedTournaments, playerAliases } =
    useCasualGamesStore();
  const { state: tournamentState } = useTournamentStore();

  const topFive = useMemo(() => {
    const snaps: UnifiedTournamentState[] = [];
    let hasSanta = false;
    for (const arch of archivedTournaments) {
      if (arch.id === SANTA_COINCHE_ARCHIVED_TOURNAMENT.id) {
        hasSanta = true;
      }
      if (arch.snapshotState !== null && arch.snapshotState !== undefined) {
        snaps.push(arch.snapshotState);
      }
    }
    if (!hasSanta && SANTA_COINCHE_ARCHIVED_TOURNAMENT.snapshotState !== undefined) {
      snaps.push(SANTA_COINCHE_ARCHIVED_TOURNAMENT.snapshotState);
    }

    const all = computeCombinedAnnualLeaderboard(
      games,
      tournamentState,
      directory,
      snaps,
      playerAliases,
    );
    const placed = all.filter((p) => p.isPlaced);
    if (placed.length >= 3) {
      return placed.slice(0, 5);
    }
    return all.slice(0, 5);
  }, [games, tournamentState, directory, archivedTournaments, playerAliases]);

  const [animatedScores, setAnimatedScores] = useState<number[]>(() =>
    topFive.map((p) => p.annualPoints),
  );

  useEffect(() => {
    const targets = topFive.map((p) => p.annualPoints);
    if (prefersReducedMotion() || targets.length === 0) {
      setAnimatedScores(targets);
      return;
    }

    const tracker = { progress: 0 };
    const tween = gsap.to(tracker, {
      progress: 1,
      duration: 0.78,
      delay: 0.16,
      ease: "power2.out",
      onUpdate: () => {
        setAnimatedScores(
          targets.map((val) => {
            const start = Math.max(900, val - 90);
            return Math.round(start + (val - start) * tracker.progress);
          }),
        );
      },
      onComplete: () => {
        setAnimatedScores(targets);
      },
    });

    return () => {
      tween.kill();
    };
  }, [props.runKey, topFive]);

  let maxPts = 1100;
  let minPts = 950;
  for (const p of topFive) {
    if (p.annualPoints > maxPts) {
      maxPts = p.annualPoints;
    }
    if (p.annualPoints < minPts) {
      minPts = p.annualPoints;
    }
  }
  const span = Math.max(80, maxPts - minPts + 40);

  return (
    <div key={`lb-${props.runKey}`} className="ws-slide-body">
      <div className="ws-header-block ws-anim-in" style={{ animationDelay: "40ms" }}>
        <span className="ws-eyebrow">
          Saison 2026–2027 · Elo mis à jour
        </span>
        <h2 className="ws-title">
          Top 5 Général
        </h2>
      </div>

      <div className="ws-lb-list">
        {topFive.map((player, idx) => {
          const shownPts = animatedScores[idx] ?? player.annualPoints;
          const pct = Math.max(
            26,
            Math.min(100, Math.round(((player.annualPoints - (minPts - 40)) / span) * 100)),
          );
          let placeAttr = "other";
          if (idx === 0) {
            placeAttr = "1";
          } else if (idx === 1) {
            placeAttr = "2";
          } else if (idx === 2) {
            placeAttr = "3";
          }

          return (
            <div
              key={player.playerKey}
              className="ws-lb-row ws-anim-slide-x"
              data-place={placeAttr}
              style={{ animationDelay: `${120 + idx * 75}ms` }}
            >
              <div className="ws-lb-row-top">
                <div className="ws-lb-ident">
                  <span className="ws-lb-rank">#{player.rank}</span>
                  <span className="ws-lb-name">{player.displayName}</span>
                </div>
                <div className="ws-lb-pts tabular-nums">
                  <strong>{shownPts}</strong>
                  <span>pts</span>
                </div>
              </div>
              <div className="ws-lb-bar-track">
                <div
                  className="ws-lb-bar-fill ws-anim-bar"
                  style={{
                    width: `${pct}%`,
                    animationDelay: `${220 + idx * 75}ms`,
                  }}
                />
              </div>
              <div className="ws-lb-meta tabular-nums">
                <span>
                  {player.gamesWon} V – {player.gamesLost} D
                </span>
                <span>{player.gamesPlayed} parties</span>
              </div>
            </div>
          );
        })}
      </div>

      <Link
        href="/classement"
        className="cs-ranking-link ws-cta-link"
        onClick={(e) => {
          e.stopPropagation();
          if (props.onClose !== undefined) {
            props.onClose();
          }
        }}
      >
        <span>Ouvrir le classement complet</span>
        <ArrowRightIcon size={16} />
      </Link>
    </div>
  );
}

const FAN_BADGE_IDS: readonly string[] = [
  "mastery-winstreak-15",
  "creator",
  "own-creator",
  "crown-gold",
  "mastery-generale",
];

// SLIDE 4 : Eventail 3D Clash Royale des nouveaux badges Coinch'Eirb
export function WrappedBadgesSlide(props: WrappedSlideCommonProps) {
  const fanBadges = useMemo(() => {
    const defs: BadgeDefinition[] = [];
    for (const id of FAN_BADGE_IDS) {
      const found = findBadgeById(id);
      if (found !== null) {
        defs.push(found);
      }
    }
    return defs;
  }, []);

  return (
    <div key={`badges-${props.runKey}`} className="ws-slide-body">
      <div className="ws-header-block ws-anim-in" style={{ animationDelay: "40ms" }}>
        <span className="ws-eyebrow">
          <CrownIcon size={12} />
          <span>Nouveauté Arène · {PUBLIC_BADGES_COUNT} Trophées</span>
        </span>
        <h2 className="ws-title">
          Badges Clash Royale
        </h2>
      </div>

      <div className="ws-fan-stage">
        <div className="ws-fan-rays" aria-hidden="true" />
        {fanBadges.map((badge, idx) => {
          let zIdx = 2;
          if (idx === 2) {
            zIdx = 5;
          } else if (idx === 1 || idx === 3) {
            zIdx = 4;
          }
          let badgePx = 88;
          if (idx === 2) {
            badgePx = 116;
          }
          return (
            <div
              key={badge.id}
              className="ws-fan-badge"
              data-fan-idx={String(idx)}
              style={{ zIndex: zIdx }}
            >
              <BadgeArtwork badge={badge} size={badgePx} />
            </div>
          );
        })}
      </div>

      <div className="ws-badges-copy">
        <p className="ws-badges-pitch">
          Couronnes de tournoi, séries de victoires, Capot, Générale et le défi secret{" "}
          <strong>Own Creator</strong> (3 victoires de suite face à @gastongast).
        </p>
        <div className="ws-rarity-row">
          <span className="ws-rarity-chip ws-anim-in" data-r="common" style={{ animationDelay: "460ms" }}>
            Commun
          </span>
          <span className="ws-rarity-chip ws-anim-in" data-r="rare" style={{ animationDelay: "520ms" }}>
            Rare
          </span>
          <span className="ws-rarity-chip ws-anim-in" data-r="epic" style={{ animationDelay: "580ms" }}>
            Épique
          </span>
          <span className="ws-rarity-chip ws-anim-in" data-r="legendary" style={{ animationDelay: "640ms" }}>
            Légendaire
          </span>
        </div>
      </div>

      <Link
        href="/badges"
        className="cs-ranking-link ws-cta-link ws-cta-gold"
        onClick={(e) => {
          e.stopPropagation();
          if (props.onClose !== undefined) {
            props.onClose();
          }
        }}
      >
        <span>Découvrir mes Trophées &amp; Badges</span>
        <ArrowRightIcon size={16} />
      </Link>
    </div>
  );
}
