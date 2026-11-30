"use client";

import { useEffect, useState } from "react";
import { InstallAppGuideCard } from "@/components/layout/InstallAppGuideModal";
import { QrCodeSvg } from "@/components/live/QrCodeSvg";
import { CheckIcon, UsersIcon } from "@/components/icons/Icons";
import { useClubAccount } from "@/lib/auth/use-club-account";

interface ShareWebsiteBannerProps {
  compact?: boolean;
}

const DEFAULT_PUBLIC_URL = "https://coincheirb-tau.vercel.app";

/**
 * Barre de partage minimaliste et editoriale :
 * - Aucun lien brut souligne type 2010
 * - Boutons epures : Copier le lien, Telegram, QR Code BAR, Installer l'App.
 */
export function ShareWebsiteBanner(props: ShareWebsiteBannerProps) {
  const { account } = useClubAccount();
  const [siteUrl, setSiteUrl] = useState<string>(DEFAULT_PUBLIC_URL);
  const [copiedSite, setCopiedSite] = useState<boolean>(false);
  const [copiedInvite, setCopiedInvite] = useState<boolean>(false);
  const [showQr, setShowQr] = useState<boolean>(false);
  const [showAppGuide, setShowAppGuide] = useState<boolean>(false);

  useEffect(() => {
    if (
      typeof window !== "undefined" &&
      window.location.origin.length > 0 &&
      !window.location.origin.includes("localhost")
    ) {
      setSiteUrl(window.location.origin.replace(/\/+$/, ""));
      return;
    }
    const configured = process.env.NEXT_PUBLIC_SITE_URL;
    if (
      configured !== undefined &&
      configured.trim().length > 8 &&
      !configured.includes("localhost") &&
      !configured.includes("example.com")
    ) {
      setSiteUrl(configured.trim().replace(/\/+$/, ""));
    }
  }, []);

  let partnerInviteUrl = `${siteUrl}/jouer`;
  if (account !== null && account.firstName.trim().length > 0) {
    partnerInviteUrl = `${siteUrl}/jouer?partenaire=${encodeURIComponent(account.firstName.trim())}`;
  }

  const telegramShareUrl = `https://t.me/share/url?url=${encodeURIComponent(
    partnerInviteUrl,
  )}&text=${encodeURIComponent(
    "Rejoins Coinch'Eirb (ENSEIRB-MATMECA) — Classements & Parties au BAR",
  )}`;

  async function handleCopyUrl(targetUrl: string, kind: "site" | "invite") {
    try {
      await navigator.clipboard.writeText(targetUrl);
      if (kind === "site") {
        setCopiedSite(true);
        window.setTimeout(() => setCopiedSite(false), 2200);
      } else {
        setCopiedInvite(true);
        window.setTimeout(() => setCopiedInvite(false), 2200);
      }
    } catch {
      // Fallback
    }
  }

  let copySiteLabel = "Copier le lien";
  if (copiedSite) {
    copySiteLabel = "Copié";
  }

  let copyInviteLabel = "Inviter mon duo";
  if (copiedInvite) {
    copyInviteLabel = "Lien duo copié";
  }

  return (
    <section
      aria-label="Partager Coinch'Eirb"
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "10px",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "8px",
          flexWrap: "wrap",
          padding: "10px 14px",
          borderRadius: "10px",
          backgroundColor: "var(--bg-surface)",
          border: "1px solid var(--border-subtle)",
        }}
      >
        <span
          style={{
            fontSize: "12px",
            fontWeight: 600,
            letterSpacing: "0.04em",
            textTransform: "uppercase",
            color: "var(--ink-secondary)",
          }}
        >
          Partager le club
        </span>

        <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn btn-sm btn-secondary"
            onClick={() => {
              void handleCopyUrl(siteUrl, "site");
            }}
          >
            {copiedSite && <CheckIcon size={13} />}
            <span>{copySiteLabel}</span>
          </button>

          {account !== null && (
            <button
              type="button"
              className="btn btn-sm btn-secondary"
              onClick={() => {
                void handleCopyUrl(partnerInviteUrl, "invite");
              }}
            >
              <UsersIcon size={13} />
              <span>{copyInviteLabel}</span>
            </button>
          )}

          <a
            href={telegramShareUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-sm btn-secondary"
          >
            <span>Telegram</span>
          </a>

          <button
            type="button"
            className="btn btn-sm btn-secondary"
            onClick={() => {
              setShowQr((prev) => !prev);
              setShowAppGuide(false);
            }}
          >
            <span>
              {showQr && "Masquer QR"}
              {!showQr && "QR Code"}
            </span>
          </button>

          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() => {
              setShowAppGuide((prev) => !prev);
              setShowQr(false);
            }}
          >
            <span>Mettre en App</span>
          </button>
        </div>
      </div>

      {showQr && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "16px",
            flexWrap: "wrap",
            padding: "14px",
            borderRadius: "10px",
            border: "1px solid var(--border-strong)",
            backgroundColor: "#161210",
            color: "#f7f2e8",
          }}
        >
          <div
            style={{
              padding: "10px",
              borderRadius: "8px",
              backgroundColor: "#fffdf8",
            }}
          >
            <QrCodeSvg value={siteUrl} size={148} />
          </div>
          <div style={{ flex: "1 1 180px" }}>
            <strong
              className="font-display"
              style={{
                fontSize: "20px",
                textTransform: "uppercase",
                color: "#e8a628",
              }}
            >
              Scanne au BAR
            </strong>
            <p
              style={{
                margin: "4px 0 6px",
                fontSize: "13px",
                color: "#d5c7b8",
              }}
            >
              Ouvre l&apos;appareil photo de ton téléphone pour rejoindre
              directement Coinch&apos;Eirb.
            </p>
            <span
              className="tabular-nums"
              style={{
                display: "inline-block",
                padding: "3px 8px",
                borderRadius: "6px",
                backgroundColor: "rgba(232, 166, 40, 0.16)",
                color: "#e8a628",
                fontSize: "11.5px",
                fontWeight: 700,
              }}
            >
              {siteUrl}
            </span>
          </div>
        </div>
      )}

      {showAppGuide && (
        <InstallAppGuideCard onClose={() => setShowAppGuide(false)} />
      )}
    </section>
  );
}
