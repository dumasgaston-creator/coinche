"use client";

import { useState } from "react";
import Link from "next/link";
import { ClubAccountGateCard } from "@/components/auth/ClubAccountGateCard";
import { InstallAppGuideCard } from "@/components/layout/InstallAppGuideModal";
import { PlayerWarningModal } from "@/components/layout/PlayerWarningModal";
import { useClubAccount } from "@/lib/auth/use-club-account";
import { useOfflineMode } from "@/lib/offline/use-offline-mode";
import { CheckIcon, LockIcon, UsersIcon } from "@/components/icons/Icons";

/**
 * Barre d'en-tete epuree (optimisee a 375 px) :
 * - Gauche : Logo abeille Coinch'Eirb + Titre
 * - Droite : Bouton compact « App » (guide icone iPhone) + Bouton « Connexion / @Pseudo » avec Face ID.
 * (Le theme Clair/Sombre est dans /settings et l'ecran /live est reserve a l'admin.)
 */
export function AppHeader() {
  const { account, loading } = useClubAccount();
  const { offlineMode, effectiveOffline, toggleOfflineMode } = useOfflineMode();
  const [accountOpen, setAccountOpen] = useState<boolean>(false);
  const [appGuideOpen, setAppGuideOpen] = useState<boolean>(false);

  return (
    <header className="app-header">
      <div className="app-header-inner">
        <Link href="/" className="brand-link" aria-label="Accueil Coinch'Eirb">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/assets/media/logo-abeilles.jpg"
            alt="Logo abeilles Coinch'Eirb"
            width={34}
            height={34}
            className="brand-logo"
          />
          <span className="brand-wordmark">
            <span className="brand-name">Coinch&apos;Eirb</span>
            <span className="brand-sub">ENSEIRB · BAR</span>
          </span>
        </Link>

        <div className="header-actions">
          {effectiveOffline && (
            <button
              type="button"
              className="header-quick-link"
              data-active="true"
              onClick={() => {
                if (offlineMode) {
                  toggleOfflineMode();
                }
              }}
              title="Mode hors-ligne actif (zéro requête serveur · éco batterie)"
            >
              <span>Hors-ligne</span>
            </button>
          )}

          <button
            type="button"
            className="header-quick-link"
            data-active={String(appGuideOpen)}
            onClick={() => {
              setAppGuideOpen((prev) => !prev);
              setAccountOpen(false);
            }}
            title="Installer l'icône Coinch'Eirb sur iPhone ou Android"
          >
            <span>App</span>
          </button>

          {!effectiveOffline && !loading && account !== null && (
            <button
              type="button"
              className="header-quick-link"
              data-active="true"
              onClick={() => {
                setAccountOpen((prev) => !prev);
                setAppGuideOpen(false);
              }}
              title="Mon compte vérifié & Face ID"
            >
              <CheckIcon size={13} />
              <span>{account.pseudo}</span>
            </button>
          )}

          {!effectiveOffline && !loading && account === null && (
            <button
              type="button"
              className="header-quick-link"
              data-active={String(accountOpen)}
              onClick={() => {
                setAccountOpen((prev) => !prev);
                setAppGuideOpen(false);
              }}
              title="Se connecter ou activer Face ID"
            >
              <UsersIcon size={14} />
              <span>Connexion</span>
            </button>
          )}
        </div>
      </div>

      {accountOpen && (
        <div
          style={{
            maxWidth: "560px",
            margin: "8px auto 0",
            padding: "0 12px 10px",
          }}
        >
          <div style={{ position: "relative" }}>
            <ClubAccountGateCard
              compact
              title="Mon compte & Face ID"
              onSuccess={() => setAccountOpen(false)}
            />
            <button
              type="button"
              onClick={() => setAccountOpen(false)}
              aria-label="Fermer"
              style={{
                position: "absolute",
                top: "10px",
                right: "10px",
                background: "transparent",
                border: "none",
                color: "var(--ink-muted)",
                padding: "4px",
              }}
            >
              <LockIcon size={12} />
            </button>
          </div>
        </div>
      )}

      {appGuideOpen && (
        <div
          style={{
            maxWidth: "640px",
            margin: "8px auto 0",
            padding: "0 12px 10px",
          }}
        >
          <InstallAppGuideCard onClose={() => setAppGuideOpen(false)} />
        </div>
      )}

      <PlayerWarningModal />
    </header>
  );
}
