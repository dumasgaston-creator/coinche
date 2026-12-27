"use client";

import { useMemo } from "react";
import Link from "next/link";
import type { ClubAccountProfile } from "@/lib/auth/use-club-account";
import { findBadgeById } from "@/lib/badges/badges-catalog";
import { evaluatePlayerBadges } from "@/lib/badges/badges-engine";
import { useEquippedBadges } from "@/lib/badges/badges-storage";
import { useCasualGamesStore } from "@/lib/casual/use-casual-store";
import { useTournamentStore } from "@/lib/tournament/use-tournament-store";
import type { UnifiedTournamentState } from "@/lib/tournament/live-store-types";
import { BadgeArtwork } from "@/components/badges/BadgeArtwork";
import { ArrowRightIcon, ShieldBadgeIcon } from "@/components/icons/Icons";
import "@/components/badges/badges.css";

interface ProfileBadgesStripProps {
  account: ClubAccountProfile;
}

// Affiche les badges equipes sur le profil joueur (Creator / Own Creator / etc.) + lien /badges
export function ProfileBadgesStrip(props: ProfileBadgesStripProps) {
  const { games, archivedTournaments } = useCasualGamesStore();
  const { state: tournamentState } = useTournamentStore();

  const archivedSnapshots = useMemo(() => {
    const snaps: UnifiedTournamentState[] = [];
    for (const item of archivedTournaments) {
      if (item.snapshotState !== null && item.snapshotState !== undefined) {
        snaps.push(item.snapshotState);
      }
    }
    return snaps;
  }, [archivedTournaments]);

  const snapshot = useMemo(
    () =>
      evaluatePlayerBadges({
        account: props.account,
        casualGames: games,
        tournamentState,
        archivedSnapshots,
      }),
    [props.account, games, tournamentState, archivedSnapshots],
  );

  const unlockedIds = useMemo(() => {
    const ids: string[] = [];
    for (const item of snapshot.badges) {
      if (item.unlocked) {
        ids.push(item.definition.id);
      }
    }
    return ids;
  }, [snapshot.badges]);

  const { equippedIds } = useEquippedBadges(props.account.pseudo, unlockedIds);

  return (
    <div className="profile-badges-strip">
      <div className="profile-badges-list">
        {equippedIds.length > 0 &&
          equippedIds.map((badgeId) => {
            const def = findBadgeById(badgeId);
            if (def === null) {
              return null;
            }
            return (
              <span key={def.id} className="profile-badge-chip">
                <BadgeArtwork badge={def} size={22} />
                <span>{def.shortLabel}</span>
              </span>
            );
          })}

        {equippedIds.length === 0 && (
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              fontSize: "12px",
              color: "var(--ink-muted)",
            }}
          >
            <ShieldBadgeIcon size={14} />
            <span>
              {snapshot.unlockedCount} badge(s) débloqué(s) · aucun équipé
            </span>
          </span>
        )}
      </div>

      <Link
        href="/badges"
        className="btn btn-sm btn-secondary"
        style={{ padding: "4px 9px", fontSize: "11.5px" }}
      >
        <span>Trophées &amp; Badges</span>
        <ArrowRightIcon size={12} />
      </Link>
    </div>
  );
}
