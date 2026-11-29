"use client";

import { useState } from "react";
import { XIcon } from "@/components/icons/Icons";

interface InstallAppGuideProps {
  onClose?: () => void;
  embedded?: boolean;
}

/**
 * Guide visuel illustre pas-a-pas pour installer Coinch'Eirb en application
 * sur l'ecran d'accueil iPhone (Safari iOS) ou Android (Chrome).
 */
export function InstallAppGuideCard(props: InstallAppGuideProps) {
  const [platform, setPlatform] = useState<"ios" | "android">("ios");

  return (
    <div
      className="card"
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "14px",
        padding: "18px",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "10px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/assets/media/logo-abeilles.jpg"
            alt="Icône App Coinch'Eirb"
            width={40}
            height={40}
            style={{
              borderRadius: "10px",
              border: "1.5px solid var(--accent-amber)",
              objectFit: "cover",
            }}
          />
          <div>
            <div
              style={{
                fontSize: "11px",
                fontWeight: 700,
                letterSpacing: "0.08em",
                textTransform: "uppercase",
                color: "var(--accent-terracotta)",
              }}
            >
              Web App Plein Écran · Face ID
            </div>
            <h3
              className="font-display"
              style={{
                margin: 0,
                fontSize: "22px",
                fontWeight: 800,
                textTransform: "uppercase",
                lineHeight: 1.05,
              }}
            >
              Mettre Coinch&apos;Eirb en App
            </h3>
          </div>
        </div>

        {props.onClose !== undefined && (
          <button
            type="button"
            className="btn btn-sm btn-secondary"
            onClick={props.onClose}
            aria-label="Fermer le guide"
          >
            <XIcon size={15} />
          </button>
        )}
      </div>

      <div className="segmented" style={{ maxWidth: "260px" }}>
        <button
          type="button"
          className="segmented-btn"
          data-active={String(platform === "ios")}
          onClick={() => setPlatform("ios")}
        >
          iPhone (Safari)
        </button>
        <button
          type="button"
          className="segmented-btn"
          data-active={String(platform === "android")}
          onClick={() => setPlatform("android")}
        >
          Android (Chrome)
        </button>
      </div>

      {platform === "ios" && (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(175px, 1fr))",
            gap: "12px",
          }}
        >
          {/* ETAPE 1 IPHONE */}
          <div
            style={{
              background: "var(--bg-surface-alt)",
              border: "1px solid var(--border-subtle)",
              borderRadius: "10px",
              padding: "12px",
              display: "flex",
              flexDirection: "column",
              gap: "8px",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "6px",
                fontSize: "12px",
                fontWeight: 700,
              }}
            >
              <span
                style={{
                  width: "22px",
                  height: "22px",
                  borderRadius: "6px",
                  background: "#161210",
                  color: "#E8A628",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontFamily: "var(--font-display)",
                  fontSize: "14px",
                  fontWeight: 800,
                }}
              >
                1
              </span>
              <span>Appuie sur Partager</span>
            </div>

            <svg
              viewBox="0 0 220 96"
              style={{
                width: "100%",
                height: "84px",
                borderRadius: "8px",
                background: "#161210",
                display: "block",
              }}
              aria-label="Bouton Partager en bas de Safari"
            >
              <rect x="14" y="16" width="192" height="24" rx="12" fill="#261F1B" />
              <text
                x="110"
                y="32"
                textAnchor="middle"
                fill="#D5C7B8"
                fontSize="10"
                fontFamily="sans-serif"
                fontWeight="600"
              >
                coincheirb-tau.vercel.app
              </text>
              <rect
                x="88"
                y="48"
                width="44"
                height="38"
                rx="8"
                fill="rgba(232,166,40,0.22)"
                stroke="#E8A628"
                strokeWidth="1.5"
              />
              <path
                d="M110 55 V71 M104 60 L110 54 L116 60"
                stroke="#E8A628"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
              />
              <path
                d="M101 65 V77 H119 V65"
                stroke="#E8A628"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
              />
            </svg>

            <span style={{ fontSize: "12px", color: "var(--ink-secondary)" }}>
              En bas au centre de <strong>Safari</strong>, touche l&apos;icône
              carrée avec la flèche vers le haut.
            </span>
          </div>

          {/* ETAPE 2 IPHONE */}
          <div
            style={{
              background: "var(--bg-surface-alt)",
              border: "1px solid var(--border-subtle)",
              borderRadius: "10px",
              padding: "12px",
              display: "flex",
              flexDirection: "column",
              gap: "8px",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "6px",
                fontSize: "12px",
                fontWeight: 700,
              }}
            >
              <span
                style={{
                  width: "22px",
                  height: "22px",
                  borderRadius: "6px",
                  background: "#161210",
                  color: "#E8A628",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontFamily: "var(--font-display)",
                  fontSize: "14px",
                  fontWeight: 800,
                }}
              >
                2
              </span>
              <span>Sur l&apos;écran d&apos;accueil</span>
            </div>

            <svg
              viewBox="0 0 220 96"
              style={{
                width: "100%",
                height: "84px",
                borderRadius: "8px",
                background: "#161210",
                display: "block",
              }}
              aria-label="Option Sur l'écran d'accueil"
            >
              <rect
                x="14"
                y="24"
                width="192"
                height="48"
                rx="10"
                fill="#261F1B"
                stroke="#E8A628"
                strokeWidth="1.5"
              />
              <text
                x="28"
                y="52"
                fill="#F7F2E8"
                fontSize="11.5"
                fontFamily="sans-serif"
                fontWeight="700"
              >
                Sur l&apos;écran d&apos;accueil
              </text>
              <rect
                x="170"
                y="35"
                width="24"
                height="24"
                rx="6"
                fill="none"
                stroke="#E8A628"
                strokeWidth="1.8"
              />
              <path
                d="M182 41 V53 M176 47 H188"
                stroke="#E8A628"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>

            <span style={{ fontSize: "12px", color: "var(--ink-secondary)" }}>
              Fais défiler le menu vers le bas et touche{" "}
              <strong>« Sur l&apos;écran d&apos;accueil »</strong>.
            </span>
          </div>

          {/* ETAPE 3 IPHONE */}
          <div
            style={{
              background: "var(--bg-surface-alt)",
              border: "1px solid var(--border-subtle)",
              borderRadius: "10px",
              padding: "12px",
              display: "flex",
              flexDirection: "column",
              gap: "8px",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "6px",
                fontSize: "12px",
                fontWeight: 700,
              }}
            >
              <span
                style={{
                  width: "22px",
                  height: "22px",
                  borderRadius: "6px",
                  background: "#161210",
                  color: "#E8A628",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontFamily: "var(--font-display)",
                  fontSize: "14px",
                  fontWeight: 800,
                }}
              >
                3
              </span>
              <span>App &amp; Face ID prêts</span>
            </div>

            <svg
              viewBox="0 0 220 96"
              style={{
                width: "100%",
                height: "84px",
                borderRadius: "8px",
                background: "#161210",
                display: "block",
              }}
              aria-label="Icône Coinch'Eirb sur l'écran d'accueil"
            >
              <rect
                x="86"
                y="14"
                width="48"
                height="48"
                rx="12"
                fill="#E8A628"
              />
              <text
                x="110"
                y="45"
                textAnchor="middle"
                fill="#161210"
                fontSize="22"
                fontFamily="sans-serif"
                fontWeight="900"
              >
                ♠
              </text>
              <text
                x="110"
                y="78"
                textAnchor="middle"
                fill="#F7F2E8"
                fontSize="11"
                fontFamily="sans-serif"
                fontWeight="700"
              >
                Coinch&apos;Eirb
              </text>
            </svg>

            <span style={{ fontSize: "12px", color: "var(--ink-secondary)" }}>
              Touche <strong>Ajouter</strong> : l&apos;icône abeille apparaît sur
              ton iPhone en plein écran !
            </span>
          </div>
        </div>
      )}

      {platform === "android" && (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(175px, 1fr))",
            gap: "12px",
          }}
        >
          <div
            style={{
              background: "var(--bg-surface-alt)",
              border: "1px solid var(--border-subtle)",
              borderRadius: "10px",
              padding: "12px",
            }}
          >
            <strong style={{ fontSize: "13px" }}>1. Menu Chrome (⋮)</strong>
            <p style={{ margin: "6px 0 0", fontSize: "12px", color: "var(--ink-secondary)" }}>
              Touche les <strong>3 points verticaux ⋮</strong> en haut à droite
              de Chrome.
            </p>
          </div>
          <div
            style={{
              background: "var(--bg-surface-alt)",
              border: "1px solid var(--border-subtle)",
              borderRadius: "10px",
              padding: "12px",
            }}
          >
            <strong style={{ fontSize: "13px" }}>
              2. Ajouter à l&apos;écran d&apos;accueil
            </strong>
            <p style={{ margin: "6px 0 0", fontSize: "12px", color: "var(--ink-secondary)" }}>
              Sélectionne <strong>« Installer l&apos;application »</strong> ou{" "}
              <strong>« Ajouter à l&apos;écran d&apos;accueil »</strong>.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
