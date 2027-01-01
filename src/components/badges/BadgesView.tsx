"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ClubAccountGateCard } from "@/components/auth/ClubAccountGateCard";
import { BadgeArtwork } from "@/components/badges/BadgeArtwork";
import { BadgeHoloStage } from "@/components/badges/BadgeHoloStage";
import {
  ArrowRightIcon,
  CrownIcon,
  LockIcon,
  ShieldBadgeIcon,
  TrophyIcon,
  XIcon,
} from "@/components/icons/Icons";
import {
  playBuiltinSoundPreset,
  readSoundEnabledPreference,
} from "@/components/live/sound-engine";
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
import type { UnifiedTournamentState } from "@/lib/tournament/live-store-types";
import { useTournamentStore } from "@/lib/tournament/use-tournament-store";

// Ordre de defilement du Coffre Legendaire & Epique
const SHOWCASE_BADGE_IDS: readonly string[] = [
  "creator",
  "own-creator",
  "annual-champion",
  "monthly-top1",
  "crown-gold",
  "mastery-generale",
  "mastery-winstreak-30",
  "mastery-capot",
];

// Sous-espace Badges Coinch'Eirb (style vitrine profil Clash Royale)
export function BadgesView() {
  const { account } = useClubAccount();
  const { games, archivedTournaments, adjustments, playerAliases, playerPromos } =
    useCasualGamesStore();
  const { state: tournamentState } = useTournamentStore();

  const [activeTab, setActiveTab] = useState<"all" | BadgeCategory>("all");
  const [selectedBadge, setSelectedBadge] = useState<EvaluatedBadge | null>(
    null,
  );
  const [slamTrigger, setSlamTrigger] = useState<number>(0);
  const [showcaseIndex, setShowcaseIndex] = useState<number | null>(null);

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
        account,
        casualGames: games,
        tournamentState,
        archivedSnapshots,
        adjustments,
        playerAliases,
        playerPromos,
      }),
    [account, games, tournamentState, archivedSnapshots, adjustments, playerAliases, playerPromos],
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

  // Dans la grille, les secrets non debloques restent 100% invisibles
  // et Own Creator remplace le slot vide de Creator des qu'il est debloque
  const collectionGridItems = useMemo(() => {
    const items: EvaluatedBadge[] = [];
    for (const item of snapshot.badges) {
      if (item.definition.secret === true && !item.unlocked) {
        continue;
      }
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

  // Onglet Secrets affiche uniquement si au moins un secret est debloque
  const visibleCategoryTabs = useMemo(() => {
    if (snapshot.secretUnlockedCount > 0) {
      return [...BADGE_CATEGORY_TABS, { id: "secret" as const, label: "Secrets" }];
    }
    return BADGE_CATEGORY_TABS;
  }, [snapshot.secretUnlockedCount]);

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

  const openBadgeDetail = useCallback((item: EvaluatedBadge, fromShowcaseIdx: number | null) => {
    setShowcaseIndex(fromShowcaseIdx);
    setSelectedBadge(item);
    setSlamTrigger((prev) => prev + 1);
  }, []);

  const closeModal = useCallback(() => {
    setSelectedBadge(null);
    setShowcaseIndex(null);
  }, []);

  // Ouvre ou avance dans le Coffre Legendaire (demo 3D Clash Royale)
  const openShowcaseAt = useCallback(
    (nextIdx: number) => {
      const safeIdx = nextIdx % SHOWCASE_BADGE_IDS.length;
      const targetId = SHOWCASE_BADGE_IDS[safeIdx];
      let found: EvaluatedBadge | null = null;
      for (const item of snapshot.badges) {
        if (item.definition.id === targetId) {
          found = item;
          break;
        }
      }
      if (found === null) {
        return;
      }
      if (readSoundEnabledPreference()) {
        playBuiltinSoundPreset("victory_fanfare");
      }
      openBadgeDetail(found, safeIdx);
    },
    [snapshot.badges, openBadgeDetail],
  );

  // Echap pr fermer la modale badge
  useEffect(() => {
    if (selectedBadge === null) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closeModal();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [selectedBadge, closeModal]);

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

  let secretCounterLabel: string | null = null;
  if (snapshot.secretUnlockedCount === 1) {
    secretCounterLabel = "+1 secret";
  } else if (snapshot.secretUnlockedCount > 1) {
    secretCounterLabel = `+${snapshot.secretUnlockedCount} secrets`;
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
            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: "8px" }}>
              <div className="badges-hero-counter">
                <strong>
                  {snapshot.publicUnlockedCount} / {snapshot.totalCount}
                </strong>
                <span>Débloqués</span>
                {secretCounterLabel !== null && (
                  <span className="badges-hero-secret-sub">{secretCounterLabel}</span>
                )}
              </div>
              <button
                type="button"
                className="badges-showcase-trigger"
                onClick={() => openShowcaseAt(0)}
              >
                <TrophyIcon size={12} />
                <span>Coffre 3D</span>
              </button>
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
                        openBadgeDetail(item, null);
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
              onClick={() => openBadgeDetail(creatorItem, null)}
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
              onClick={() => openBadgeDetail(ownCreatorItem, null)}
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
          {visibleCategoryTabs.map((tab) => {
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
        <section
          key={`grid-${activeTab}`}
          className="badges-grid"
          aria-label="Collection des badges"
        >
          {collectionGridItems.map((item, idx) => {
            const isEquipped = equippedIds.includes(item.definition.id);
            let cardTitle = item.definition.shortLabel;
            if (item.isEmptyCreatorSlot) {
              cardTitle = "Creator (Vide)";
            }
            const delayMs = Math.min(idx, 12) * 24;

            return (
              <button
                key={item.definition.id}
                type="button"
                className="badge-tile"
                data-rarity={item.definition.rarity}
                data-secret={String(item.definition.secret === true)}
                data-unlocked={String(item.unlocked)}
                style={{ animationDelay: `${delayMs}ms` }}
                onClick={() => openBadgeDetail(item, null)}
              >
                {item.definition.secret === true && (
                  <span className="badge-secret-pill">Secret</span>
                )}
                {(item.earnedCount ?? 0) > 1 && (
                  <span className="badge-tile-count-pill">
                    ×{item.earnedCount}
                  </span>
                )}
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

        {/* Note collection 3D */}
        <p
          style={{
            margin: "4px 0 8px",
            fontSize: "11.5px",
            color: "var(--ink-muted)",
            textAlign: "center",
          }}
        >
          {snapshot.totalCount} blasons 3D sculptés style Arène · Commun, Rare, Épique et Légendaire. Touche un badge pour l&apos;inspecter en 3D.
        </p>
      </div>

      {/* 5. MODALE DETAIL 3D & EQUIPEMENT SUR LE PROFIL */}
      {selectedBadge !== null && (
        <div
          className="badge-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={`Détail du badge ${selectedBadge.definition.name}`}
          onClick={closeModal}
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
              <div style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                <span
                  className="badge-rarity-pill"
                  data-rarity={selectedBadge.definition.rarity}
                >
                  {BADGE_RARITY_LABELS[selectedBadge.definition.rarity]}
                </span>
                {selectedBadge.definition.secret === true && (
                  <span className="badge-secret-pill-inline">Secret</span>
                )}
              </div>
              <button
                type="button"
                onClick={closeModal}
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

            <BadgeHoloStage
              badge={selectedBadge.definition}
              size={156}
              locked={
                showcaseIndex === null &&
                !selectedBadge.unlocked &&
                selectedBadge.definition.imageUrl === null
              }
              emptyCreatorSlot={
                showcaseIndex === null && selectedBadge.isEmptyCreatorSlot
              }
              slamTrigger={slamTrigger}
            />

            <span className="badge-holo-hint">
              Glisse ton doigt sur le blason pour l&apos;incliner en 3D
            </span>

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
              {selectedBadge.earnedMonths !== undefined &&
                selectedBadge.earnedMonths.length > 0 && (
                  <div
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      gap: "5px",
                      marginTop: "4px",
                    }}
                  >
                    {selectedBadge.earnedMonths.map((mLabel) => (
                      <span
                        key={mLabel}
                        className="pf-meta-pill"
                        style={{
                          padding: "2px 8px",
                          fontSize: "10.5px",
                          borderRadius: "999px",
                          border: "1px solid rgba(232, 166, 40, 0.5)",
                          backgroundColor: "rgba(232, 166, 40, 0.14)",
                          color: "var(--ink-primary)",
                          fontWeight: 700,
                        }}
                      >
                        {mLabel}
                      </span>
                    ))}
                  </div>
                )}
            </div>

            {/* Actions 3D : rejouer l'impact + blason suivant en mode Coffre */}
            <div style={{ width: "100%", display: "flex", gap: "8px" }}>
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                style={{ flex: 1 }}
                onClick={() => setSlamTrigger((prev) => prev + 1)}
              >
                Rejouer l&apos;impact
              </button>
              {showcaseIndex !== null && (
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  style={{ flex: 1 }}
                  onClick={() => openShowcaseAt(showcaseIndex + 1)}
                >
                  <span>
                    Suivant ({showcaseIndex + 1}/{SHOWCASE_BADGE_IDS.length})
                  </span>
                  <ArrowRightIcon size={13} />
                </button>
              )}
            </div>

            {account !== null && selectedBadge.unlocked && (
              <button
                type="button"
                className="btn btn-primary"
                style={{ width: "100%" }}
                onClick={() => {
                  if (readSoundEnabledPreference()) {
                    playBuiltinSoundPreset("victory_fanfare");
                  }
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
