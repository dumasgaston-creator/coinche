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
  SunIcon,
} from "@/components/icons/Icons";
import { useTheme } from "@/components/theme/ThemeProvider";

const A11Y_CONTRAST_KEY = "coincheirb-a11y-contrast";

/**
 * Ecran Settings (/settings) epure et minimaliste :
 * - Bascule Theme Clair (#F7F2E8) / Theme Sombre (#161210)
 * - Compte joueur par Pseudo + Mot de passe + Face ID / Touch ID (sans aucun email)
 * - Guide visuel illustre pour installer l'icone App sur iPhone et Android.
 */
export function SettingsView() {
  const { theme, setTheme } = useTheme();
  const [highContrast, setHighContrast] = useState<boolean>(false);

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
