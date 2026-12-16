"use client";

import { useMemo, useState } from "react";
import { ClubAccountGateCard } from "@/components/auth/ClubAccountGateCard";
import { BadgeArtwork } from "@/components/badges/BadgeArtwork";
import {
  CrownIcon,
  LockIcon,
  ShieldBadgeIcon,
  XIcon,
} from "@/components/icons/Icons";
import { useClubAccount } from "@/lib/auth/use-club-account";
import {
  BADGE_CATEGORY_TABS,
  BADGE_RARITY_LABELS,
  MAX_EQUIPPED_BADGES,
  OWN_CREATOR_STREAK_TARGET,
  findBadgeById,
  type BadgeCategory,
} from "@/lib/badges/badges-catalog";
import {
  evaluatePlayerBadges,
  type EvaluatedBadge,
} from "@/lib/badges/badges-engine";
import { useEquippedBadges } from "@/lib/badges/badges-storage";
import { useCasualGamesStore } from "@/lib/casual/use-casual-store";
import { useTournamentStore } from "@/lib/tournament/use-tournament-store";

// Sous-espace Badges Coinch'Eirb (style vitrine profil Clash Royale)
export function BadgesView() {
  const { account } = useClubAccount();
  const { games } = useCasualGamesStore();
  const { state: tournamentState } = useTournamentStore();

  const [activeTab, setActiveTab] = useState<"all" | BadgeCategory>("all");
  const [selectedBadge, setSelectedBadge] = useState<EvaluatedBadge | null>(
    null,
  );

  const snapshot = useMemo(
    () =>
      evaluatePlayerBadges({
        account,
        casualGames: games,
        tournamentState,
      }),
    [account, games, tournamentState],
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

  const { equippedIds, toggleEquipBadge } = useEquippedBadges(
    account?.pseudo,
    unlockedIds,
  );

  // Dans la grille, Own Creator remplace le slot vide de Creator des qu'il est debloque
  const collectionGridItems = useMemo(() => {
    const items: EvaluatedBadge[] = [];
    for (const item of snapshot.badges) {
      if (item.definition.id === "creator") {
        if (!snapshot.isCreator && snapshot.creatorChallenge.unlockedOwnCreator) {
          continue;
        }
      }
      if (item.definition.id === "own-creator") {
        if (snapshot.isCreator || !snapshot.creatorChallenge.unlockedOwnCreator) {
          continue;
        }
      }
      if (activeTab !== "all" && item.definition.category !== activeTab) {
        continue;
      }
      items.push(item);
    }
    return items;
  }, [snapshot, activeTab]);

  // Recupere les 2 items Creator & Own Creator pr la vitrine duel
  const creatorItem = useMemo(() => {
    for (const item of snapshot.badges) {
      if (item.definition.id === "creator") {
        return item;
      }
    }
    return snapshot.featuredCreatorSlot;
  }, [snapshot]);

  const ownCreatorItem = useMemo(() => {
    for (const item of snapshot.badges) {
      if (item.definition.id === "own-creator") {
        return item;
      }
    }
    return snapshot.featuredCreatorSlot;
  }, [snapshot]);

  let profileTitle = "Trophées & Badges";
  let profileEyebrow = "Collection Coinch'Eirb · Style Arène";
  if (account !== null) {
    profileTitle = `@${account.pseudo}`;
    if (snapshot.isCreator) {
      profileEyebrow = "Fondateur Coinch'Eirb · Compte Creator";
    } else {
      profileEyebrow = `${account.firstName} · 3 badges affichés sur le profil`;
    }
  }

  const slotIndices = [0, 1, 2];

  let selectedProgressPercent = 0;
  let selectedIsEquipped = false;
  if (selectedBadge !== null) {
    if (selectedBadge.progressTarget > 0) {
      selectedProgressPercent = Math.min(
        100,
        Math.round(
          (selectedBadge.progressCurrent / selectedBadge.progressTarget) * 100,
        ),
      );
    }
    selectedIsEquipped = equippedIds.includes(selectedBadge.definition.id);
  }

  let duelHeadline = "Défi secret : détrôner @gastongast";
  if (snapshot.isCreator) {
    duelHeadline = "Ton blason unique + le défi lancé aux challengers";
  } else if (snapshot.creatorChallenge.unlockedOwnCreator) {
    duelHeadline = "Exploit validé · Own Creator remplace Creator !";
  }

  return (
    <div className="container-mobile">
      <div className="badges-page">
        {/* 1. BANNIERE PROFIL CLASH ROYALE (3 SLOTS EQUIPES) */}
        <section className="badges-hero-banner" aria-label="Bannière profil badges">
          <div className="badges-hero-top">
            <div>
              <span className="badges-hero-eyebrow">
                <CrownIcon size={13} />
                <span>{profileEyebrow}</span>
              </span>
              <h1 className="badges-hero-title">{profileTitle}</h1>
            </div>
            <div className="badges-hero-counter">
              <strong>
                {snapshot.unlockedCount} / {snapshot.totalCount}
              </strong>
              <span>Débloqués</span>
            </div>
          </div>

          <div className="badges-profile-slots" aria-label="Badges équipés sur le profil">
            {slotIndices.map((slotIdx) => {
              const badgeId = equippedIds[slotIdx];
              let def = null;
              if (badgeId !== undefined) {
                def = findBadgeById(badgeId);
              }
              if (def === null) {
                return (
                  <div
                    key={`empty-${slotIdx}`}
                    className="badges-profile-slot"
                    data-empty="true"
                  >
                    <ShieldBadgeIcon size={24} />
                    <span className="badges-profile-slot-name">
                      Slot {slotIdx + 1} libre
                    </span>
                  </div>
                );
              }

              return (
                <button
                  key={def.id}
                  type="button"
                  className="badges-profile-slot"
                  onClick={() => {
                    for (const item of snapshot.badges) {
                      if (item.definition.id === def.id) {
                        setSelectedBadge(item);
                        break;
                      }
                    }
                  }}
                >
                  <BadgeArtwork badge={def} size={56} />
                  <span className="badges-profile-slot-name">{def.shortLabel}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Connexion rapide si visiteur */}
        {account === null && (
          <ClubAccountGateCard
            compact
            title="Connecte-toi (@gastongast ou ton pseudo) pour équiper tes badges"
          />
        )}

        {/* 2. VITRINE VEDETTE : CREATOR vs OWN CREATOR */}
        <section className="creator-duel-card" aria-labelledby="creator-duel-title">
          <div className="creator-duel-header">
            <h2 id="creator-duel-title" className="creator-duel-title">
              Badge Créateur &amp; Pioche Own Creator
            </h2>
            <span className="badge-rarity-pill" data-rarity="legendary">
              Légendaire
            </span>
          </div>

          <p style={{ margin: 0, fontSize: "12.5px", color: "var(--ink-secondary)" }}>
            {duelHeadline}
          </p>

          <div className="creator-duel-grid">
            <button
              type="button"
              className="creator-duel-tile"
              data-unlocked={String(creatorItem.unlocked)}
              onClick={() => setSelectedBadge(creatorItem)}
            >
              <BadgeArtwork
                badge={creatorItem.definition}
                size={96}
              />
              <span className="creator-duel-tile-title">Creator</span>
              <span className="creator-duel-tile-sub">
                Exclusif @gastongast
              </span>
            </button>

            <button
              type="button"
              className="creator-duel-tile"
              data-unlocked={String(ownCreatorItem.unlocked)}
              onClick={() => setSelectedBadge(ownCreatorItem)}
            >
              <BadgeArtwork
                badge={ownCreatorItem.definition}
                size={96}
              />
              <span className="creator-duel-tile-title">Own Creator</span>
              <span className="creator-duel-tile-sub">
                3 victoires en 3 matchs vs Gaston
              </span>
            </button>
          </div>

          {!snapshot.isCreator && (
            <div className="creator-streak-bar">
              <div className="creator-streak-row">
                <span>Série en cours face à Gaston</span>
                <span style={{ color: "#E8A628", fontVariantNumeric: "tabular-nums" }}>
                  {snapshot.creatorChallenge.currentStreakVsCreator} /{" "}
                  {OWN_CREATOR_STREAK_TARGET}
                </span>
              </div>
              <div className="creator-streak-pips" aria-hidden="true">
                {[1, 2, 3].map((step) => {
                  const filled =
                    snapshot.creatorChallenge.bestStreakVsCreator >= step ||
                    snapshot.creatorChallenge.currentStreakVsCreator >= step;
                  return (
                    <div
                      key={step}
                      className="creator-streak-pip"
                      data-filled={String(filled)}
                    />
                  );
                })}
              </div>
              <span style={{ fontSize: "11.5px", color: "var(--ink-muted)" }}>
                Bilan contre Gaston : {snapshot.creatorChallenge.winsVsCreator} V –{" "}
                {snapshot.creatorChallenge.lossesVsCreator} D. À 3 victoires de suite,
                la pioche remplace automatiquement le badge vide de Creator.
              </span>
            </div>
          )}
        </section>

        {/* 3. FILTRES PAR CATEGORIE */}
        <div className="badges-tabs-row" role="tablist" aria-label="Catégories de badges">
          {BADGE_CATEGORY_TABS.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                className="badges-tab-btn"
                data-active={String(isActive)}
                onClick={() => setActiveTab(tab.id)}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* 4. GRILLE COLLECTION */}
        <section className="badges-grid" aria-label="Collection des badges">
          {collectionGridItems.map((item) => {
            const isEquipped = equippedIds.includes(item.definition.id);
            let cardTitle = item.definition.shortLabel;
            if (item.isEmptyCreatorSlot) {
              cardTitle = "Creator (Vide)";
            }

            return (
              <button
                key={item.definition.id}
                type="button"
                className="badge-tile"
                data-rarity={item.definition.rarity}
                data-unlocked={String(item.unlocked)}
                onClick={() => setSelectedBadge(item)}
              >
                {isEquipped && (
                  <span className="badge-tile-equipped-dot">Profil</span>
                )}
                <BadgeArtwork
                  badge={item.definition}
                  size={66}
                  locked={!item.unlocked}
                  emptyCreatorSlot={item.isEmptyCreatorSlot}
                />
                <span className="badge-tile-name">{cardTitle}</span>
                <span className="badge-tile-meta">{item.progressLabel}</span>
              </button>
            );
          })}
        </section>

        {/* Note honnete sur les illustrations progressives */}
        <p
          style={{
            margin: "4px 0 8px",
            fontSize: "11.5px",
            color: "var(--ink-muted)",
            textAlign: "center",
          }}
        >
          Visuels 3D générés pour Creator &amp; Own Creator · les couronnes, mois Top 10
          et anciennetés utilisent des blasons vectoriels en attendant leurs illustrations.
        </p>
      </div>

      {/* 5. MODALE DETAIL & EQUIPEMENT SUR LE PROFIL */}
      {selectedBadge !== null && (
        <div
          className="badge-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={`Détail du badge ${selectedBadge.definition.name}`}
          onClick={() => setSelectedBadge(null)}
        >
          <div
            className="badge-modal-card"
            onClick={(event) => {
              event.stopPropagation();
            }}
          >
            <div
              style={{
                width: "100%",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <span
                className="badge-rarity-pill"
                data-rarity={selectedBadge.definition.rarity}
              >
                {BADGE_RARITY_LABELS[selectedBadge.definition.rarity]}
              </span>
              <button
                type="button"
                onClick={() => setSelectedBadge(null)}
                aria-label="Fermer"
                style={{
                  width: "32px",
                  height: "32px",
                  borderRadius: "999px",
                  border: "1px solid var(--border-subtle)",
                  backgroundColor: "var(--bg-surface-alt)",
                  color: "var(--ink-primary)",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: "pointer",
                }}
              >
                <XIcon size={16} />
              </button>
            </div>

            <BadgeArtwork
              badge={selectedBadge.definition}
              size={148}
              locked={!selectedBadge.unlocked && selectedBadge.definition.imageUrl === null}
              emptyCreatorSlot={selectedBadge.isEmptyCreatorSlot}
            />

            <h3
              style={{
                margin: 0,
                fontFamily: "'Barlow Condensed', sans-serif",
                fontSize: "28px",
                lineHeight: 1,
                textTransform: "uppercase",
              }}
            >
              {selectedBadge.definition.name}
            </h3>

            <p style={{ margin: 0, fontSize: "13px", color: "var(--ink-secondary)" }}>
              {selectedBadge.definition.description}
            </p>

            <div
              style={{
                width: "100%",
                display: "flex",
                flexDirection: "column",
                gap: "5px",
                textAlign: "left",
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  fontSize: "12px",
                  fontWeight: 700,
                }}
              >
                <span>{selectedBadge.definition.unlockHint}</span>
              </div>
              <div className="badge-progress-track">
                <div
                  className="badge-progress-fill"
                  style={{ width: `${selectedProgressPercent}%` }}
                />
              </div>
              <span
                style={{
                  fontSize: "11.5px",
                  color: "var(--ink-muted)",
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                Statut : {selectedBadge.progressLabel}
              </span>
            </div>

            {account !== null && selectedBadge.unlocked && (
              <button
                type="button"
                className="btn btn-primary"
                style={{ width: "100%" }}
                onClick={() => {
                  toggleEquipBadge(selectedBadge.definition.id);
                }}
              >
                {selectedIsEquipped && "Retirer de mon profil"}
                {!selectedIsEquipped &&
                  `Équiper sur mon profil (${equippedIds.length}/${MAX_EQUIPPED_BADGES})`}
              </button>
            )}

            {account !== null && !selectedBadge.unlocked && (
              <div
                style={{
                  width: "100%",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "6px",
                  padding: "9px 12px",
                  borderRadius: "10px",
                  backgroundColor: "var(--bg-surface-alt)",
                  fontSize: "12.5px",
                  fontWeight: 700,
                  color: "var(--ink-muted)",
                }}
              >
                <LockIcon size={14} />
                <span>Débloque ce badge pour l&apos;équiper</span>
              </div>
            )}

            {account === null && (
              <div
                style={{
                  fontSize: "12px",
                  color: "var(--ink-muted)",
                }}
              >
                Connecte-toi avec ton compte pour sauvegarder ce badge sur ton profil.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
