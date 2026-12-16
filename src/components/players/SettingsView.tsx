"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ClubAccountGateCard } from "@/components/auth/ClubAccountGateCard";
import { InstallAppGuideCard } from "@/components/layout/InstallAppGuideModal";
import {
  ArrowRightIcon,
  LockIcon,
  MoonIcon,
  SettingsIcon,
  ShieldBadgeIcon,
  SunIcon,
} from "@/components/icons/Icons";
import { useTheme } from "@/components/theme/ThemeProvider";
import {
  readCasualMemesEnabled,
  writeCasualMemesEnabled,
} from "@/lib/memes/casual-meme-prefs";
import {
  readSoundEnabledPreference,
  writeSoundEnabledPreference,
} from "@/components/live/sound-engine";
import { useOfflineMode } from "@/lib/offline/use-offline-mode";

const A11Y_CONTRAST_KEY = "coincheirb-a11y-contrast";

/**
 * Ecran Settings (/settings) epure et minimaliste :
 * - Bascule Theme Clair (#F7F2E8) / Theme Sombre (#161210)
 * - Compte joueur par Pseudo + Mot de passe + Face ID / Touch ID (sans aucun email)
 * - Guide visuel illustre pour installer l'icone App sur iPhone et Android.
 */
export function SettingsView() {
  const { theme, setTheme } = useTheme();
  const { offlineMode, isBrowserOffline, effectiveOffline, toggleOfflineMode } =
    useOfflineMode();
  const [highContrast, setHighContrast] = useState<boolean>(false);
  const [casualMemesEnabled, setCasualMemesEnabled] = useState<boolean>(true);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);

  useEffect(() => {
    try {
      const savedContrast = window.localStorage.getItem(A11Y_CONTRAST_KEY);
      if (savedContrast === "high") {
        setHighContrast(true);
        document.documentElement.setAttribute("data-contrast", "high");
      }
    } catch {
      // Ignore
    }
    setCasualMemesEnabled(readCasualMemesEnabled());
    setSoundEnabled(readSoundEnabledPreference());
  }, []);

  function toggleHighContrast() {
    const next = !highContrast;
    setHighContrast(next);
    if (next) {
      document.documentElement.setAttribute("data-contrast", "high");
    } else {
      document.documentElement.removeAttribute("data-contrast");
    }
    try {
      if (next) {
        window.localStorage.setItem(A11Y_CONTRAST_KEY, "high");
      } else {
        window.localStorage.removeItem(A11Y_CONTRAST_KEY);
      }
    } catch {
      // Ignore
    }
  }

  let lightActive = "false";
  let darkActive = "false";
  if (theme === "light") {
    lightActive = "true";
  } else {
    darkActive = "true";
  }

  let contrastLabel = "Standard";
  if (highContrast) {
    contrastLabel = "Contraste fort activé";
  }

  return (
    <div className="container-mobile">
      <div className="players-stack">
        {/* 1. COMPTE PSEUDO + MOT DE PASSE + FACE ID */}
        <ClubAccountGateCard title="Mon Compte (Pseudo + Mot de passe + Face ID)" />

        {/* 1b. SOUS-ESPACE BADGES & TROPHEES */}
        <section className="card" aria-labelledby="badges-space-heading">
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "12px",
              flexWrap: "wrap",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/assets/badges/creator.webp"
                alt="Badge Creator Coinch'Eirb"
                width={44}
                height={44}
                style={{ display: "block", objectFit: "contain" }}
              />
              <div>
                <h2
                  id="badges-space-heading"
                  className="section-title"
                  style={{ fontSize: "20px", margin: 0, display: "flex", alignItems: "center", gap: "6px" }}
                >
                  <ShieldBadgeIcon size={17} />
                  <span>Trophées &amp; Badges</span>
                </h2>
                <p style={{ margin: "2px 0 0", fontSize: "12px", color: "var(--ink-muted)" }}>
                  Creator, Own Creator, couronnes, Top 3 mois/année et winstreak
                </p>
              </div>
            </div>
            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
              <Link href="/memes" className="btn btn-sm btn-secondary">
                <span>Memes</span>
              </Link>
              <Link href="/badges" className="btn btn-sm btn-primary">
                <span>Ouvrir</span>
                <ArrowRightIcon size={14} />
              </Link>
            </div>
          </div>
        </section>

        {/* 2. APPARENCE & THEME */}
        <section className="card" aria-labelledby="theme-heading">
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "8px",
              marginBottom: "10px",
            }}
          >
            <div>
              <span className="eyebrow">
                <SettingsIcon size={12} />
                <span>Affichage</span>
              </span>
              <h1
                id="theme-heading"
                className="section-title"
                style={{ marginTop: "2px" }}
              >
                Thème &amp; Lisibilité
              </h1>
            </div>

            <button
              type="button"
              className="btn btn-sm btn-secondary"
              onClick={toggleHighContrast}
            >
              <span>{contrastLabel}</span>
            </button>
          </div>

          <div
            className="segmented"
            role="group"
            aria-label="Choix du thème"
          >
            <button
              type="button"
              className="segmented-btn"
              data-active={lightActive}
              onClick={() => setTheme("light")}
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "6px",
              }}
            >
              <SunIcon size={15} />
              <span>Clair (Papier)</span>
            </button>

            <button
              type="button"
              className="segmented-btn"
              data-active={darkActive}
              onClick={() => setTheme("dark")}
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "6px",
              }}
            >
              <MoonIcon size={15} />
              <span>Sombre (BAR)</span>
            </button>
          </div>
        </section>

        {/* 2A. MODE HORS-LIGNE & ECO BATTERIE */}
        <section className="card" aria-labelledby="offline-mode-heading">
          <span className="eyebrow">Économie de batterie · Compteur local</span>
          <h2
            id="offline-mode-heading"
            className="section-title"
            style={{ marginTop: "2px", marginBottom: "8px" }}
          >
            Mode Hors-ligne (sans serveur)
          </h2>
          <p
            style={{
              margin: "0 0 12px",
              fontSize: "12.5px",
              color: "var(--ink-muted)",
              lineHeight: 1.45,
            }}
          >
            Coupe toutes les connexions serveur (synchro, WebSocket temps réel,
            vérification de compte) pour compter les points localement au BAR
            sans consommer de batterie ni de réseau.
          </p>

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
              <strong style={{ fontSize: "13.5px" }}>
                {effectiveOffline && "Mode Hors-ligne actif"}
                {!effectiveOffline && "Connexion serveur active"}
              </strong>
              <div style={{ fontSize: "11.5px", color: "var(--ink-muted)" }}>
                {isBrowserOffline && "Ton téléphone est actuellement sans réseau."}
                {!isBrowserOffline &&
                  offlineMode &&
                  "0 requête réseau · Sauvegarde locale sur l'appareil."}
                {!effectiveOffline &&
                  "Active-le pour jouer en local sans connexion."}
              </div>
            </div>
            <button
              type="button"
              className="btn btn-sm btn-secondary"
              onClick={toggleOfflineMode}
            >
              {offlineMode && "Repasser en ligne"}
              {!offlineMode && "Activer (0 réseau)"}
            </button>
          </div>
        </section>

        {/* 2B. SONS & MEMES EN PARTIE LIBRE (HORS TOURNOI) */}
        <section className="card" aria-labelledby="casual-fun-heading">
          <span className="eyebrow">Parties libres au BAR (hors tournoi)</span>
          <h2
            id="casual-fun-heading"
            className="section-title"
            style={{ marginTop: "2px", marginBottom: "8px" }}
          >
            Sons &amp; Pop-ups Mèmes
          </h2>
          <p
            style={{
              margin: "0 0 12px",
              fontSize: "12.5px",
              color: "var(--ink-muted)",
              lineHeight: 1.4,
            }}
          >
            Uniquement en mode Partie libre (/jouer). En mode tournoi, les mèmes
            restent uniquement sur l&apos;écran géant (/live).
          </p>

          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "10px",
              }}
            >
              <div>
                <strong style={{ fontSize: "13.5px" }}>
                  Pop-ups mèmes validés par l&apos;Admin
                </strong>
                <div style={{ fontSize: "11.5px", color: "var(--ink-muted)" }}>
                  Début/fin de partie, Coinche, Surcoinche, Capot, Générale
                </div>
              </div>
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                onClick={() => {
                  const next = !casualMemesEnabled;
                  setCasualMemesEnabled(next);
                  writeCasualMemesEnabled(next);
                }}
              >
                {casualMemesEnabled && "Activés"}
                {!casualMemesEnabled && "Désactivés"}
              </button>
            </div>

            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "10px",
                paddingTop: "8px",
                borderTop: "1px solid var(--border-subtle)",
              }}
            >
              <div>
                <strong style={{ fontSize: "13.5px" }}>Effets sonores</strong>
                <div style={{ fontSize: "11.5px", color: "var(--ink-muted)" }}>
                  Sons de début, fin, coinche et coups spéciaux
                </div>
              </div>
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                onClick={() => {
                  const next = !soundEnabled;
                  setSoundEnabled(next);
                  writeSoundEnabledPreference(next);
                }}
              >
                {soundEnabled && "Activés"}
                {!soundEnabled && "Coupés"}
              </button>
            </div>
          </div>
        </section>

        {/* 3. GUIDE VISUEL APPLICATION IPHONE / ANDROID */}
        <InstallAppGuideCard embedded />

        {/* 4. LIENS DISCRETS */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "10px",
            flexWrap: "wrap",
          }}
        >
          <Link
            href="/mentions-legales"
            className="btn btn-sm btn-secondary"
          >
            <LockIcon size={13} />
            <span>Mentions légales</span>
          </Link>

          <Link href="/ma-table" className="btn btn-sm btn-primary">
            <span>Aller à Ma table</span>
            <ArrowRightIcon size={15} />
          </Link>
        </div>
      </div>
    </div>
  );
}
