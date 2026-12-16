"use client";

import { findBadgeById } from "@/lib/badges/badges-catalog";
import { BadgeArtwork } from "@/components/badges/BadgeArtwork";
import "@/components/badges/badges.css";

interface MiniBadgesRowProps {
  badgeIds: readonly string[];
  variant: "inline" | "podium" | "profile";
}

// Affiche les badges equipes d'un joueur :
// - "inline" : en petit sous son nom au classement
// - "podium" : mini blasons centres sous son nom sur le podium
// - "profile" : vitrine complete dans sa fiche profil au clic
export function MiniBadgesRow(props: MiniBadgesRowProps) {
  const badges = props.badgeIds
    .map((id) => findBadgeById(id))
    .filter((def) => def !== null);

  if (badges.length === 0) {
    return null;
  }

  if (props.variant === "podium") {
    return (
      <div className="mini-badges-podium" aria-label="Badges équipés">
        {badges.map((def) => (
          <span
            key={def.id}
            className="mini-badge-podium-pill"
            title={def.name}
          >
            <BadgeArtwork badge={def} size={15} />
            <span>{def.shortLabel}</span>
          </span>
        ))}
      </div>
    );
  }

  if (props.variant === "profile") {
    return (
      <div className="public-profile-badges-card">
        <span className="public-profile-badges-label">Badges équipés</span>
        <div className="public-profile-badges-list">
          {badges.map((def) => (
            <span
              key={def.id}
              className="profile-badge-chip"
              title={def.description}
            >
              <BadgeArtwork badge={def} size={22} />
              <span>{def.name}</span>
            </span>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="mini-badges-inline" aria-label="Badges équipés">
      {badges.map((def) => (
        <span key={def.id} className="mini-badge-chip" title={def.name}>
          <BadgeArtwork badge={def} size={15} />
          <span>{def.shortLabel}</span>
        </span>
      ))}
    </div>
  );
}
