"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { BadgeArtwork } from "@/components/badges/BadgeArtwork";
import { BadgeHoloStage } from "@/components/badges/BadgeHoloStage";
import { PlayerPersonalRecapModal } from "@/components/profile/PlayerPersonalRecapModal";
import "@/components/profile/profile.css";
import {
  ArrowLeftIcon,
  CheckIcon,
  SparklesIcon,
  TrophyIcon,
  UsersIcon,
  XIcon,
} from "@/components/icons/Icons";
import { useClubAccount } from "@/lib/auth/use-club-account";
import {
  BADGE_RARITY_LABELS,
  MAX_EQUIPPED_BADGES,
} from "@/lib/badges/badges-catalog";
import {
  evaluatePlayerBadges,
  type EvaluatedBadge,
} from "@/lib/badges/badges-engine";
import {
  resolveEquippedBadgesForPlayer,
  useAllEquippedBadgesMap,
  useEquippedBadges,
} from "@/lib/badges/badges-storage";
import {
  INITIAL_ELO_RATING,
  PLACEMENT_MIN_GAMES,
  claimGuestProfileForConnectedAccount,
  computeCombinedAnnualLeaderboard,
  computeEnseirbTeamLeaderboard,
  computePlayerMatchHistoryMap,
  type PlayerAnnualStandingLive,
  type PlayerMatchHistoryEntry,
} from "@/lib/casual/casual-store";
import { resolveCanonicalPlayerName } from "@/lib/casual/player-aliases";
import {
  refreshCasualSyncNow,
  useCasualGamesStore,
} from "@/lib/casual/use-casual-store";
import { normalizeComparisonKey } from "@/lib/security/sanitize";
import type { UnifiedTournamentState } from "@/lib/tournament/live-store-types";
import { useTournamentStore } from "@/lib/tournament/use-tournament-store";

function formatSigned(val: number): string {
  if (val > 0) {
    return `+${val}`;
  }
  return String(val);
}

function formatCompactDate(rawIso: string): string {
  if (rawIso.length < 10 || !rawIso.includes("T")) {
    return rawIso;
  }
  try {
    const d = new Date(rawIso);
    const dd = String(d.getDate()).padStart(2, "0");
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const hh = String(d.getHours()).padStart(2, "0");
    const min = String(d.getMinutes()).padStart(2, "0");
    return `${dd}/${mm} · ${hh}h${min}`;
  } catch {
    return rawIso;
  }
}

function profileHref(rawName: string, aliases?: Readonly<Record<string, string>>): string {
  const canon = resolveCanonicalPlayerName(rawName, aliases);
  const key = normalizeComparisonKey(canon);
  return `/joueur/${encodeURIComponent(key)}`;
}

// Sparkline SVG hairline de la courbe Elo chronologique
function EloSparkline(props: { history: readonly PlayerMatchHistoryEntry[] }) {
  const points = useMemo(() => {
    const chrono = [...props.history].reverse();
    const vals: number[] = [INITIAL_ELO_RATING];
    for (const m of chrono) {
      if (m.countsElo) {
        vals.push(m.eloAfter);
      }
    }
    return vals;
  }, [props.history]);

  if (points.length < 2) {
    return (
      <div className="pf-sparkline-box" style={{ fontSize: "11.5px", color: "var(--ink-muted)" }}>
        Courbe Elo disponible dès le premier match classé.
      </div>
    );
  }

  let minVal = points[0] ?? INITIAL_ELO_RATING;
  let maxVal = points[0] ?? INITIAL_ELO_RATING;
  for (const v of points) {
    if (v < minVal) {
      minVal = v;
    }
    if (v > maxVal) {
      maxVal = v;
    }
  }
  if (maxVal === minVal) {
    minVal -= 10;
    maxVal += 10;
  }

  const w = 320;
  const h = 68;
  const pad = 6;
  const coords = points.map((v, idx) => {
    const x = pad + (idx / (points.length - 1)) * (w - pad * 2);
    const y = h - pad - ((v - minVal) / (maxVal - minVal)) * (h - pad * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const lastPoint = points[points.length - 1] ?? INITIAL_ELO_RATING;
  let strokeColor = "#246F43";
  if (lastPoint < INITIAL_ELO_RATING) {
    strokeColor = "#C8342B";
  }

  return (
    <div className="pf-sparkline-box">
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          fontSize: "10.5px",
          color: "var(--ink-muted)",
          marginBottom: "4px",
        }}
      >
        <span>Évolution Elo ({points.length - 1} paliers/matchs)</span>
        <span className="tabular-nums">
          {minVal} → {maxVal}
        </span>
      </div>
      <svg
        viewBox={`0 0 ${w} ${h}`}
        width="100%"
        height={h}
        style={{ display: "block", overflow: "visible" }}
        aria-label="Courbe d'évolution Elo"
      >
        <polyline
          fill="none"
          stroke={strokeColor}
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={coords.join(" ")}
        />
      </svg>
    </div>
  );
}

export function PlayerProfileView(props: { rawSlug: string }) {
  const { state: tournamentState } = useTournamentStore();
  const {
    games: casualGames,
    directory: playerDirectory,
    archivedTournaments,
    adjustments,
    playerAliases,
    playerPromos,
    hydrated,
  } = useCasualGamesStore();
  const { account: clubAccount, verifiedPseudos } = useClubAccount();
  const equippedBadgesMap = useAllEquippedBadgesMap();

  const [badgeFilter, setBadgeFilter] = useState<"all" | "unlocked">("all");
  const [selectedBadge, setSelectedBadge] = useState<EvaluatedBadge | null>(null);
  const [recapOpen, setRecapOpen] = useState<boolean>(false);
  const [expandedMatchId, setExpandedMatchId] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState<string | null>(null);
  const [claimBusy, setClaimBusy] = useState<boolean>(false);
  const [claimMsg, setClaimMsg] = useState<string | null>(null);

  const decodedSlug = useMemo(() => {
    try {
      return decodeURIComponent(props.rawSlug);
    } catch {
      return props.rawSlug;
    }
  }, [props.rawSlug]);

  const targetKey = useMemo(() => {
    const canon = resolveCanonicalPlayerName(decodedSlug, playerAliases);
    return normalizeComparisonKey(canon);
  }, [decodedSlug, playerAliases]);

  const archivedSnapshots = useMemo(() => {
    const out: UnifiedTournamentState[] = [];
    for (const arch of archivedTournaments) {
      if (arch.snapshotState !== undefined && arch.snapshotState !== null) {
        out.push(arch.snapshotState);
      }
    }
    return out;
  }, [archivedTournaments]);

  const leaderboard = useMemo(() => {
    const base = computeCombinedAnnualLeaderboard(
      casualGames,
      tournamentState,
      playerDirectory,
      archivedSnapshots,
      playerAliases,
    );
    if (adjustments.length === 0) {
      return base;
    }
    const map = new Map<string, PlayerAnnualStandingLive>();
    for (const row of base) {
      map.set(row.playerKey, { ...row });
    }
    for (const adj of adjustments) {
      const existing = map.get(adj.playerKey);
      if (existing !== undefined) {
        existing.annualPoints = Math.max(
          100,
          existing.annualPoints + adj.bonusPoints,
        );
        existing.gamesWon = Math.max(0, existing.gamesWon + adj.bonusWins);
        existing.gamesLost = Math.max(0, existing.gamesLost + adj.bonusLosses);
        existing.gamesPlayed = existing.gamesWon + existing.gamesLost;
        existing.casualGames = Math.max(
          0,
          existing.casualGames + adj.bonusWins + adj.bonusLosses,
        );
        existing.isPlaced = existing.casualGames >= PLACEMENT_MIN_GAMES;
        if (existing.gamesPlayed > 0) {
          existing.winRatePercent = Math.round(
            (existing.gamesWon * 100) / existing.gamesPlayed,
          );
        }
      }
    }
    const sorted = Array.from(map.values()).sort((a, b) => {
      if (a.isPlaced !== b.isPlaced) {
        if (a.isPlaced) {
          return -1;
        }
        return 1;
      }
      if (!a.isPlaced && b.casualGames !== a.casualGames) {
        return b.casualGames - a.casualGames;
      }
      if (b.annualPoints !== a.annualPoints) {
        return b.annualPoints - a.annualPoints;
      }
      if (b.gamesWon !== a.gamesWon) {
        return b.gamesWon - a.gamesWon;
      }
      return b.netBalance - a.netBalance;
    });
    let rank = 0;
    return sorted.map((item) => {
      if (item.isPlaced) {
        rank += 1;
        return { ...item, rank };
      }
      return { ...item, rank: 0 };
    });
  }, [casualGames, tournamentState, playerDirectory, archivedSnapshots, playerAliases, adjustments]);

  const player = useMemo(() => {
    for (const row of leaderboard) {
      if (row.playerKey === targetKey) {
        return row;
      }
    }
    return null;
  }, [leaderboard, targetKey]);

  const teamLeaderboard = useMemo(
    () =>
      computeEnseirbTeamLeaderboard(
        casualGames,
        tournamentState,
        playerDirectory,
        archivedSnapshots,
        playerAliases,
      ),
    [casualGames, tournamentState, playerDirectory, archivedSnapshots, playerAliases],
  );

  const playerDuos = useMemo(() => {
    if (player === null) {
      return [];
    }
    return teamLeaderboard
      .filter((t) => {
        const k1 = normalizeComparisonKey(
          resolveCanonicalPlayerName(t.player1Name, playerAliases),
        );
        const k2 = normalizeComparisonKey(
          resolveCanonicalPlayerName(t.player2Name, playerAliases),
        );
        return k1 === player.playerKey || k2 === player.playerKey;
      })
      .slice(0, 4);
  }, [teamLeaderboard, player, playerAliases]);

  const historyMap = useMemo(
    () =>
      computePlayerMatchHistoryMap(
        casualGames,
        tournamentState,
        archivedSnapshots,
        playerAliases,
      ),
    [casualGames, tournamentState, archivedSnapshots, playerAliases],
  );

  const playerHistory = useMemo(() => {
    if (player === null) {
      return [];
    }
    return historyMap.get(player.playerKey) ?? [];
  }, [historyMap, player]);

  const verifiedKeySet = useMemo(() => {
    const s = new Set<string>();
    for (const p of verifiedPseudos) {
      const k = normalizeComparisonKey(p);
      if (k.length > 0) {
        s.add(k);
      }
    }
    if (clubAccount !== null) {
      s.add(normalizeComparisonKey(clubAccount.pseudo));
      s.add(normalizeComparisonKey(clubAccount.firstName));
    }
    return s;
  }, [verifiedPseudos, clubAccount]);

  const isOwnProfile = useMemo(() => {
    if (clubAccount === null || player === null) {
      return false;
    }
    const myCanonKey = normalizeComparisonKey(
      resolveCanonicalPlayerName(clubAccount.pseudo, playerAliases),
    );
    return myCanonKey === player.playerKey;
  }, [clubAccount, player, playerAliases]);

  const badgeSnapshot = useMemo(() => {
    if (player === null) {
      return null;
    }
    let mockAccount = null;
    if (isOwnProfile && clubAccount !== null) {
      mockAccount = clubAccount;
    }
    return evaluatePlayerBadges({
      account: mockAccount,
      playerKeys: [player.playerKey, player.displayName],
      casualGames,
      tournamentState,
      archivedSnapshots,
      adjustments,
      playerAliases,
      playerPromos,
    });
  }, [
    player,
    isOwnProfile,
    clubAccount,
    casualGames,
    tournamentState,
    archivedSnapshots,
    adjustments,
    playerAliases,
    playerPromos,
  ]);

  const unlockedBadgeIds = useMemo(() => {
    if (badgeSnapshot === null) {
      return [];
    }
    return badgeSnapshot.badges
      .filter((b) => b.unlocked)
      .map((b) => b.definition.id);
  }, [badgeSnapshot]);

  const { equippedIds: myEquippedIds, toggleEquipBadge } = useEquippedBadges(
    clubAccount?.pseudo,
    unlockedBadgeIds,
  );

  const visibleEquipped = useMemo(() => {
    if (player === null || badgeSnapshot === null) {
      return [];
    }
    if (isOwnProfile) {
      return myEquippedIds
        .map((id) => badgeSnapshot.badges.find((b) => b.definition.id === id))
        .filter((item): item is EvaluatedBadge => item !== undefined);
    }
    const resolvedIds = resolveEquippedBadgesForPlayer(equippedBadgesMap, [
      player.playerKey,
      player.displayName,
    ]);
    return resolvedIds
      .map((id) => badgeSnapshot.badges.find((ev) => ev.definition.id === id))
      .filter((item): item is EvaluatedBadge => item !== undefined);
  }, [player, badgeSnapshot, isOwnProfile, myEquippedIds, equippedBadgesMap]);

  if (!hydrated) {
    return (
      <div className="pf-shell">
        <div className="pf-card">
          <p style={{ margin: 0, color: "var(--ink-muted)" }}>
            Chargement du profil...
          </p>
        </div>
      </div>
    );
  }

  if (player === null || badgeSnapshot === null) {
    return (
      <div className="pf-shell">
        <div className="pf-topbar">
          <Link href="/classement" className="btn btn-sm btn-secondary pf-btn-tactile">
            <ArrowLeftIcon size={14} />
            <span>Retour au classement</span>
          </Link>
        </div>
        <div className="pf-card" style={{ textAlign: "center", padding: "34px 21px" }}>
          <h1 className="font-display" style={{ margin: 0, fontSize: "34px", textTransform: "uppercase" }}>
            Profil introuvable
          </h1>
          <p style={{ margin: 0, fontSize: "14px", color: "var(--ink-secondary)" }}>
            Aucun joueur enregistré sous « {decodedSlug} » pour le moment.
          </p>
        </div>
      </div>
    );
  }

  const isVerified = verifiedKeySet.has(player.playerKey);
  const playerAdj =
    adjustments.find((a) => a.playerKey === player.playerKey) ?? null;
  const adminBonus = playerAdj?.bonusPoints ?? 0;

  // Secrets non debloques masques sur le profil pour zero spoiler
  const visibleBadges = badgeSnapshot.badges.filter(
    (b) => !(b.definition.secret === true && !b.unlocked),
  );
  let displayedBadges = visibleBadges;
  if (badgeFilter === "unlocked") {
    displayedBadges = visibleBadges.filter((b) => b.unlocked);
  }
  const unlockedBadgesOnly = badgeSnapshot.badges.filter((b) => b.unlocked);

  let secretSummaryText: string | null = null;
  if (badgeSnapshot.secretUnlockedCount === 1) {
    secretSummaryText = "+1 secret";
  } else if (badgeSnapshot.secretUnlockedCount > 1) {
    secretSummaryText = `+${badgeSnapshot.secretUnlockedCount} secrets`;
  }

  const handleCopyLink = () => {
    if (typeof window === "undefined") {
      return;
    }
    const url = window.location.href;
    void navigator.clipboard?.writeText(url).then(() => {
      setCopyStatus("Lien copié !");
      window.setTimeout(() => setCopyStatus(null), 1800);
    });
  };

  let rankPillLabel = "Placement en cours";
  if (player.isPlaced && player.rank > 0) {
    rankPillLabel = `#${player.rank} Annuel`;
  }

  let promoLabel: string | null = null;
  const storedPromo = playerPromos[player.playerKey];
  if (storedPromo === "1A" || storedPromo === "2A" || storedPromo === "3A+") {
    promoLabel = storedPromo;
  }

  let bestDuoLabel: string | null = null;
  let bestDuoElo: number | null = null;
  if (playerDuos[0] !== undefined) {
    bestDuoLabel = playerDuos[0].pairLabel;
    bestDuoElo = playerDuos[0].teamPoints;
  }

  let netColor = "var(--ink-primary)";
  if (player.netBalance > 0) {
    netColor = "var(--status-pass)";
  } else if (player.netBalance < 0) {
    netColor = "var(--status-fail)";
  }

  return (
    <div className="pf-shell">
      {/* BARRE SUPERIEURE */}
      <div className="pf-topbar">
        <Link href="/classement" className="btn btn-sm btn-secondary pf-btn-tactile">
          <ArrowLeftIcon size={14} />
          <span>Classement</span>
        </Link>

        <div className="pf-topbar-actions">
          <button
            type="button"
            className="btn btn-sm btn-secondary pf-btn-tactile"
            onClick={handleCopyLink}
          >
            <span>{copyStatus ?? "Partager le lien"}</span>
          </button>
          <button
            type="button"
            className="btn btn-sm btn-primary pf-btn-tactile"
            onClick={() => setRecapOpen(true)}
          >
            <SparklesIcon size={14} />
            <span>Récap Saison</span>
          </button>
        </div>
      </div>

      {/* LIGNE 1 : NOMBRE D'OR 8 : 5 (Identite Hero + Bloc Elo & Courbe) */}
      <div className="pf-row-hero pf-enter pf-delay-1">
        <section className="pf-card pf-card-hero">
          <div className="pf-pill-row">
            <span className="pf-meta-pill pf-meta-pill-gold">
              <TrophyIcon size={13} />
              <span>{rankPillLabel}</span>
            </span>
            {isVerified && (
              <span className="pf-meta-pill pf-meta-pill-pass">
                <CheckIcon size={12} />
                <span>Compte vérifié</span>
              </span>
            )}
            {promoLabel !== null && (
              <span className="pf-meta-pill">{promoLabel}</span>
            )}
            <span className="pf-meta-pill">
              {badgeSnapshot.publicUnlockedCount} / {badgeSnapshot.totalCount} badges
              {secretSummaryText !== null && ` · ${secretSummaryText}`}
            </span>
          </div>

          <h1 className="pf-hero-name">{player.displayName}</h1>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "13px",
              flexWrap: "wrap",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              {visibleEquipped.length > 0 &&
                visibleEquipped.map((ev) => (
                  <button
                    key={ev.definition.id}
                    type="button"
                    title={ev.definition.name}
                    onClick={() => setSelectedBadge(ev)}
                    style={{
                      background: "transparent",
                      border: "none",
                      padding: 0,
                      cursor: "pointer",
                    }}
                  >
                    <BadgeArtwork badge={ev.definition} size={52} />
                  </button>
                ))}
              {visibleEquipped.length === 0 && (
                <span style={{ fontSize: "12.5px", color: "var(--ink-muted)" }}>
                  Aucun badge épinglé pour le moment.
                </span>
              )}
            </div>

            {!isVerified && clubAccount !== null && (
              <button
                type="button"
                className="btn btn-sm btn-primary pf-btn-tactile"
                disabled={claimBusy}
                onClick={() => {
                  setClaimBusy(true);
                  setClaimMsg(null);
                  void claimGuestProfileForConnectedAccount({
                    guestName: player.displayName,
                    targetPseudo: clubAccount.pseudo,
                  }).then((res) => {
                    setClaimBusy(false);
                    setClaimMsg(res.message);
                    if (res.ok) {
                      refreshCasualSyncNow();
                    }
                  });
                }}
              >
                {claimBusy && "Fusion..."}
                {!claimBusy && `C'est moi · Rallier à @${clubAccount.pseudo}`}
              </button>
            )}
          </div>

          {claimMsg !== null && (
            <p style={{ margin: 0, fontSize: "12.5px", color: "var(--accent-amber-hover)" }}>
              {claimMsg}
            </p>
          )}
        </section>

        <section className="pf-card">
          <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between" }}>
            <span className="pf-kpi-label">Elo annuel</span>
            <span className="tabular-nums" style={{ fontSize: "12px", color: "var(--ink-muted)" }}>
              Base {INITIAL_ELO_RATING}
            </span>
          </div>

          <div className="pf-elo-big">{player.annualPoints}</div>

          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "6px",
              fontSize: "12.5px",
              paddingTop: "6px",
              borderTop: "1px solid var(--border-subtle)",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span style={{ color: "var(--ink-secondary)" }}>Tournois (palier fixe)</span>
              <strong
                className="tabular-nums"
                style={{
                  color: (() => {
                    if (player.tournamentPoints > 0) {
                      return "var(--status-pass)";
                    }
                    if (player.tournamentPoints < 0) {
                      return "var(--status-fail)";
                    }
                    return "var(--ink-muted)";
                  })(),
                }}
              >
                {formatSigned(player.tournamentPoints)}
              </strong>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span style={{ color: "var(--ink-secondary)" }}>Gains BAR</span>
              <strong className="tabular-nums" style={{ color: "var(--status-pass)" }}>
                +{player.casualWinPoints}
              </strong>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span style={{ color: "var(--ink-secondary)" }}>Pertes BAR</span>
              <strong className="tabular-nums" style={{ color: "var(--status-fail)" }}>
                −{player.casualLossPenaltyPoints}
              </strong>
            </div>
            {adminBonus !== 0 && (
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: "var(--ink-secondary)" }}>Ajustement Admin</span>
                <strong className="tabular-nums">{formatSigned(adminBonus)}</strong>
              </div>
            )}
          </div>

          <EloSparkline history={playerHistory} />
        </section>
      </div>

      {/* LIGNE 2 : 5 TUILES KPI FIBONACCI */}
      <div className="pf-kpi-grid pf-enter pf-delay-2">
        <div className="pf-kpi-tile">
          <span className="pf-kpi-label">Matchs</span>
          <span className="pf-kpi-value">{player.gamesPlayed}</span>
          <span className="pf-kpi-sub">
            {player.casualGames} BAR · {player.tournamentGames} Tournoi
          </span>
        </div>
        <div className="pf-kpi-tile">
          <span className="pf-kpi-label">Victoires</span>
          <span className="pf-kpi-value">{player.winRatePercent}%</span>
          <span className="pf-kpi-sub">
            {player.gamesWon}V – {player.gamesLost}D
          </span>
        </div>
        <div className="pf-kpi-tile">
          <span className="pf-kpi-label">Goal-Average</span>
          <span className="pf-kpi-value" style={{ color: netColor }}>
            {formatSigned(player.netBalance)}
          </span>
          <span className="pf-kpi-sub">
            {player.pointsScored} / {player.pointsConceded}
          </span>
        </div>
        <div className="pf-kpi-tile">
          <span className="pf-kpi-label">Capots / Gén.</span>
          <span className="pf-kpi-value">
            {player.capotsCount} / {player.generalesCount}
          </span>
          <span className="pf-kpi-sub">Contrats majeurs</span>
        </div>
        <div className="pf-kpi-tile">
          <span className="pf-kpi-label">Coinches</span>
          <span className="pf-kpi-value">{player.coinchesCount}</span>
          <span className="pf-kpi-sub">Série actuelle : {player.currentStreak}</span>
        </div>
      </div>

      {/* LIGNE 3 : NOMBRE D'OR 5 : 8 (Affinites/Duos + Vitrine Badges) */}
      <div className="pf-row-split pf-enter pf-delay-3">
        <section className="pf-card">
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <h2
              className="font-display"
              style={{ margin: 0, fontSize: "24px", textTransform: "uppercase" }}
            >
              Affinités &amp; Duos
            </h2>
            <UsersIcon size={16} />
          </div>

          <div className="pf-relation-list">
            {player.bestPartner !== null && (
              <Link
                href={profileHref(player.bestPartner.name, playerAliases)}
                className="pf-relation-item"
              >
                <div>
                  <div style={{ fontSize: "11px", color: "var(--ink-muted)" }}>
                    Meilleur binôme
                  </div>
                  <strong>{player.bestPartner.name}</strong>
                </div>
                <span className="tabular-nums" style={{ fontSize: "12px", fontWeight: 700, color: "var(--status-pass)" }}>
                  {player.bestPartner.wins}V / {player.bestPartner.games}
                </span>
              </Link>
            )}

            {player.favoriteVictim !== null && (
              <Link
                href={profileHref(player.favoriteVictim.name, playerAliases)}
                className="pf-relation-item"
              >
                <div>
                  <div style={{ fontSize: "11px", color: "var(--ink-muted)" }}>
                    Victime préférée
                  </div>
                  <strong>{player.favoriteVictim.name}</strong>
                </div>
                <span className="tabular-nums" style={{ fontSize: "12px", fontWeight: 700, color: "var(--status-pass)" }}>
                  {player.favoriteVictim.wins}V / {player.favoriteVictim.games}
                </span>
              </Link>
            )}

            {player.nemesis !== null && (
              <Link
                href={profileHref(player.nemesis.name, playerAliases)}
                className="pf-relation-item"
              >
                <div>
                  <div style={{ fontSize: "11px", color: "var(--ink-muted)" }}>
                    Bête noire
                  </div>
                  <strong>{player.nemesis.name}</strong>
                </div>
                <span className="tabular-nums" style={{ fontSize: "12px", fontWeight: 700, color: "var(--status-fail)" }}>
                  {player.nemesis.losses}D / {player.nemesis.games}
                </span>
              </Link>
            )}

            {player.bestPartner === null &&
              player.favoriteVictim === null &&
              player.nemesis === null && (
                <p style={{ margin: 0, fontSize: "12.5px", color: "var(--ink-muted)" }}>
                  Joue encore quelques parties pour révéler tes affinités.
                </p>
              )}
          </div>

          {playerDuos.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: "8px", paddingTop: "8px", borderTop: "1px solid var(--border-subtle)" }}>
              <span className="pf-kpi-label">Ses duos les plus actifs</span>
              {playerDuos.map((duo) => (
                <div
                  key={duo.teamKey}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    fontSize: "12.5px",
                  }}
                >
                  <strong>{duo.pairLabel}</strong>
                  <span className="tabular-nums" style={{ color: "var(--ink-secondary)" }}>
                    {duo.teamPoints} Elo ({duo.matchesWon}V–{duo.matchesLost}D)
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="pf-card">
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
                className="font-display"
                style={{ margin: 0, fontSize: "24px", textTransform: "uppercase" }}
              >
                Badges ({badgeSnapshot.publicUnlockedCount}/{badgeSnapshot.totalCount}
                {secretSummaryText !== null && ` · ${secretSummaryText}`})
              </h2>
            </div>
            <div className="segmented" style={{ maxWidth: "210px" }}>
              <button
                type="button"
                className="segmented-btn"
                data-active={String(badgeFilter === "all")}
                onClick={() => setBadgeFilter("all")}
              >
                Tous
              </button>
              <button
                type="button"
                className="segmented-btn"
                data-active={String(badgeFilter === "unlocked")}
                onClick={() => setBadgeFilter("unlocked")}
              >
                Obtenus ({badgeSnapshot.unlockedCount})
              </button>
            </div>
          </div>

          <div className="pf-badge-grid">
            {displayedBadges.map((item) => {
              const isEquipped =
                isOwnProfile && myEquippedIds.includes(item.definition.id);
              return (
                <button
                  key={item.definition.id}
                  type="button"
                  className="pf-badge-cell"
                  data-rarity={item.definition.rarity}
                  data-secret={String(item.definition.secret === true)}
                  data-unlocked={String(item.unlocked)}
                  data-equipped={String(isEquipped)}
                  onClick={() => setSelectedBadge(item)}
                >
                  {item.definition.secret === true && (
                    <span className="pf-badge-secret-tag">Secret</span>
                  )}
                  {(item.earnedCount ?? 0) > 1 && (
                    <span className="pf-badge-count">×{item.earnedCount}</span>
                  )}
                  <BadgeArtwork
                    badge={item.definition}
                    size={54}
                    locked={!item.unlocked}
                    emptyCreatorSlot={item.isEmptyCreatorSlot}
                  />
                  <strong style={{ fontSize: "11px", lineHeight: 1.2 }}>
                    {item.definition.shortLabel}
                  </strong>
                  <span style={{ fontSize: "10px", color: "var(--ink-muted)" }}>
                    {item.unlocked && BADGE_RARITY_LABELS[item.definition.rarity]}
                    {!item.unlocked && "Verrouillé"}
                  </span>
                </button>
              );
            })}
            {displayedBadges.length === 0 && (
              <p style={{ margin: 0, fontSize: "13px", color: "var(--ink-muted)", gridColumn: "1 / -1" }}>
                Aucun badge débloqué pour le moment.
              </p>
            )}
          </div>
        </section>
      </div>

      {/* LIGNE 4 : HISTORIQUE COMPLET (13fr) */}
      <section className="pf-card pf-enter pf-delay-4">
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "8px" }}>
          <h2 className="font-display" style={{ margin: 0, fontSize: "24px", textTransform: "uppercase" }}>
            Historique complet ({playerHistory.length})
          </h2>
          <span style={{ fontSize: "12px", color: "var(--ink-muted)" }}>
            Clique sur un joueur pour ouvrir son profil
          </span>
        </div>

        {playerHistory.length === 0 && (
          <p style={{ margin: 0, fontSize: "13px", color: "var(--ink-muted)" }}>
            Aucun match enregistré pour ce joueur.
          </p>
        )}

        <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
          {playerHistory.map((m) => {
            const isStageRow =
              m.tournamentStageLabel !== undefined &&
              m.tournamentStageLabel !== null &&
              m.tournamentStageLabel.length > 0;
            const isOpen = expandedMatchId === m.matchId;

            let deltaColor = "var(--ink-muted)";
            let deltaText = "0 Elo";
            if (m.countsElo) {
              if (m.eloDelta > 0) {
                deltaColor = "var(--status-pass)";
                deltaText = `+${m.eloDelta} Elo`;
              } else if (m.eloDelta < 0) {
                deltaColor = "var(--status-fail)";
                deltaText = `${m.eloDelta} Elo`;
              }
            } else if (m.source === "tournament") {
              deltaText = "Palier final";
            }

            let badgeClass = "badge badge-neutral";
            let badgeText = "En cours";
            if (isStageRow) {
              badgeText = "Palier Tournoi";
              if (m.eloDelta > 0) {
                badgeClass = "badge badge-pass";
              } else {
                badgeClass = "badge badge-fail";
              }
            } else if (m.status !== "in_progress") {
              if (m.won) {
                badgeClass = "badge badge-pass";
                badgeText = "Victoire";
              } else {
                badgeClass = "badge badge-fail";
                badgeText = "Défaite";
              }
            }

            return (
              <div key={m.matchId} className="pf-match-card">
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", flexWrap: "wrap" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap", fontSize: "13px" }}>
                    <span className={badgeClass}>{badgeText}</span>
                    {isStageRow && (
                      <>
                        <strong>{m.tournamentStageLabel}</strong>
                        <span className="font-display tabular-nums" style={{ fontSize: "16px", fontWeight: 700 }}>
                          {m.scoreA}V – {m.scoreB}D
                        </span>
                      </>
                    )}
                    {!isStageRow && (
                      <>
                        <span>
                          <Link href={profileHref(m.teamA[0], playerAliases)} className="pf-player-link">
                            {m.teamA[0]}
                          </Link>
                          {" & "}
                          <Link href={profileHref(m.teamA[1], playerAliases)} className="pf-player-link">
                            {m.teamA[1]}
                          </Link>
                        </span>
                        <span
                          className="font-display tabular-nums"
                          style={{
                            fontSize: "18px",
                            fontWeight: 800,
                            padding: "1px 8px",
                            borderRadius: "999px",
                            backgroundColor: "var(--bg-elevated)",
                          }}
                        >
                          {m.scoreA} – {m.scoreB}
                        </span>
                        <span>
                          <Link href={profileHref(m.teamB[0], playerAliases)} className="pf-player-link">
                            {m.teamB[0]}
                          </Link>
                          {" & "}
                          <Link href={profileHref(m.teamB[1], playerAliases)} className="pf-player-link">
                            {m.teamB[1]}
                          </Link>
                        </span>
                      </>
                    )}
                  </div>

                  <div style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
                    <strong className="tabular-nums" style={{ fontSize: "13px", color: deltaColor }}>
                      {deltaText}
                    </strong>
                    {m.countsElo && (
                      <span className="tabular-nums" style={{ fontSize: "11px", color: "var(--ink-muted)" }}>
                        ({m.eloBefore} → {m.eloAfter})
                      </span>
                    )}
                  </div>
                </div>

                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", flexWrap: "wrap", fontSize: "11.5px", color: "var(--ink-muted)" }}>
                  <span>
                    {formatCompactDate(m.dateIso)} · {m.locationLabel}
                  </span>
                  {(!isStageRow && m.deals.length > 0) && (
                    <button
                      type="button"
                      className="btn btn-sm btn-secondary pf-btn-tactile"
                      style={{ minHeight: "24px", padding: "0 9px", fontSize: "11px" }}
                      onClick={() => {
                        if (isOpen) {
                          setExpandedMatchId(null);
                        } else {
                          setExpandedMatchId(m.matchId);
                        }
                      }}
                    >
                      {isOpen && `Masquer donnes (${m.deals.length})`}
                      {!isOpen && `Voir donnes (${m.deals.length})`}
                    </button>
                  )}
                </div>

                {isOpen && (
                  <div className="pf-deals-grid">
                    {m.deals.map((d) => (
                      <div
                        key={d.id}
                        style={{
                          padding: "6px 8px",
                          borderRadius: "4px",
                          border: "1px solid var(--border-subtle)",
                          backgroundColor: "var(--bg-card)",
                          fontSize: "11.5px",
                          display: "flex",
                          justifyContent: "space-between",
                        }}
                      >
                        <span style={{ color: "var(--ink-muted)" }}>#{d.dealNumber}</span>
                        <strong className="tabular-nums">
                          {d.pointsTeamA}–{d.pointsTeamB}
                        </strong>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* MODALE INSPECTEUR 3D DE BADGE */}
      {selectedBadge !== null && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 1250,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "16px",
            backgroundColor: "var(--bg-overlay)",
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setSelectedBadge(null);
            }
          }}
        >
          <div
            className="card"
            style={{
              position: "relative",
              width: "100%",
              maxWidth: "360px",
              padding: "21px",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: "12px",
              textAlign: "center",
            }}
          >
            <button
              type="button"
              onClick={() => setSelectedBadge(null)}
              aria-label="Fermer"
              style={{
                position: "absolute",
                top: "12px",
                right: "12px",
                background: "transparent",
                border: "none",
                color: "var(--ink-muted)",
                cursor: "pointer",
              }}
            >
              <XIcon size={16} />
            </button>

            <BadgeHoloStage
              badge={selectedBadge.definition}
              locked={!selectedBadge.unlocked}
              emptyCreatorSlot={selectedBadge.isEmptyCreatorSlot}
              slamTrigger={1}
            />

            <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
              <strong className="font-display" style={{ fontSize: "26px", textTransform: "uppercase" }}>
                {selectedBadge.definition.name}
              </strong>
              <span style={{ fontSize: "12px", color: "var(--accent-amber-hover)", fontWeight: 700 }}>
                {BADGE_RARITY_LABELS[selectedBadge.definition.rarity]}
                {selectedBadge.definition.secret === true && " · Secret"}
                {" · "}
                {selectedBadge.progressLabel}
              </span>
              <p style={{ margin: "4px 0 0", fontSize: "13px", color: "var(--ink-secondary)" }}>
                {selectedBadge.definition.description}
              </p>
              {selectedBadge.earnedMonths !== undefined &&
                selectedBadge.earnedMonths.length > 0 && (
                  <div
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      justifyContent: "center",
                      gap: "5px",
                      marginTop: "6px",
                    }}
                  >
                    {selectedBadge.earnedMonths.map((mLabel) => (
                      <span
                        key={mLabel}
                        className="pf-meta-pill pf-meta-pill-gold"
                        style={{ padding: "2px 8px", fontSize: "10.5px" }}
                      >
                        {mLabel}
                      </span>
                    ))}
                  </div>
                )}
            </div>

            {isOwnProfile && selectedBadge.unlocked && (
              <button
                type="button"
                className="btn btn-primary pf-btn-tactile"
                onClick={() => toggleEquipBadge(selectedBadge.definition.id)}
              >
                {myEquippedIds.includes(selectedBadge.definition.id) && "Retirer de mon profil"}
                {!myEquippedIds.includes(selectedBadge.definition.id) &&
                  `Épingler sur mon profil (max ${MAX_EQUIPPED_BADGES})`}
              </button>
            )}
          </div>
        </div>
      )}

      {/* MODALE RECAP PERSONNEL */}
      {recapOpen && (
        <PlayerPersonalRecapModal
          player={player}
          history={playerHistory}
          unlockedBadges={unlockedBadgesOnly}
          bestDuoLabel={bestDuoLabel}
          bestDuoElo={bestDuoElo}
          onClose={() => setRecapOpen(false)}
        />
      )}
    </div>
  );
}
