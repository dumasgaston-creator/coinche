"use client";

import { useEffect, useState } from "react";
import {
  BUILTIN_SOUND_PRESETS,
  playBuiltinSoundPreset,
  readSoundEnabledPreference,
  readSoundRandomRotationPreference,
  writeSoundEnabledPreference,
  writeSoundRandomRotationPreference,
} from "@/components/live/sound-engine";
import {
  approveCommunityMeme,
  deleteCommunityMeme,
  setMemeModerationRequired,
} from "@/lib/memes/meme-bank";
import { useMemeBankStore } from "@/lib/memes/use-meme-bank";
import { CheckIcon, MegaphoneIcon } from "@/components/icons/Icons";

interface AdminModerationAndSoundsPanelProps {
  onFeedback: (msg: string, tone: "ok" | "error") => void;
}

/**
 * Onglet Admin « Moderation Memes & Banque de Sons » :
 * - Validation ou suppression des memes communautaires avant diffusion sur /live
 * - Activation de la rotation aleatoire des sons (Hog Rider, Cri de l'Aigle KAWWW, Gong Surcoinche, Roi Clash Royale, FAAAAHHH...)
 * - Test instantane de toute la bibliotheque sonore.
 */
export function AdminModerationAndSoundsPanel(
  props: AdminModerationAndSoundsPanelProps,
) {
  const { bank } = useMemeBankStore();
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [randomRotation, setRandomRotation] = useState<boolean>(true);

  useEffect(() => {
    setSoundEnabled(readSoundEnabledPreference());
    setRandomRotation(readSoundRandomRotationPreference());
  }, []);

  function handleToggleSound() {
    const next = !soundEnabled;
    setSoundEnabled(next);
    writeSoundEnabledPreference(next);
    let label = "Sons désactivés.";
    if (next) {
      label = "Sons activés.";
    }
    props.onFeedback(label, "ok");
  }

  function handleToggleRotation() {
    const next = !randomRotation;
    setRandomRotation(next);
    writeSoundRandomRotationPreference(next);
    let label = "Son fixe par événement.";
    if (next) {
      label =
        "Rotation aléatoire des sons activée (Aigle KAWWW, Hog Rider, Clash Royale, FAAAAHHH...).";
    }
    props.onFeedback(label, "ok");
  }

  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
        gap: "16px",
      }}
    >
      {/* 1. BANQUE DE SONS & ROTATION ALEATOIRE */}
      <section className="card-ruled">
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "8px",
          }}
        >
          <div>
            <span className="eyebrow">
              <MegaphoneIcon size={13} />
              <span>Bibliothèque Audio &amp; Pop-ups /live</span>
            </span>
            <h2 className="section-title" style={{ marginTop: "4px" }}>
              Sons d&apos;annonces &amp; Rotation
            </h2>
          </div>

          <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
            <button
              type="button"
              className="btn btn-sm btn-secondary"
              onClick={handleToggleSound}
            >
              {soundEnabled && "Audio : ON"}
              {!soundEnabled && "Audio : OFF"}
            </button>

            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={handleToggleRotation}
            >
              {randomRotation && "Rotation aléatoire : ON"}
              {!randomRotation && "Rotation aléatoire : OFF"}
            </button>
          </div>
        </div>

        <p style={{ fontSize: "12.5px", color: "var(--ink-secondary)", margin: "8px 0 12px" }}>
          Avec la <strong>Rotation aléatoire ON</strong>, les Capots, Générales,
          Coinches et Chutes alternent automatiquement entre le{" "}
          <strong>Cri de l&apos;Aigle (KAWWW !)</strong>,{" "}
          <strong>Hog Rider</strong>, <strong>Gong Surcoinche</strong>,{" "}
          <strong>Vine Boom</strong>, <strong>Roi Clash Royale</strong> et{" "}
          <strong>FAAAAHHH</strong> pour ne jamais répéter le même son en boucle.
        </p>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))",
            gap: "8px",
          }}
        >
          {BUILTIN_SOUND_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className="btn btn-sm btn-secondary"
              style={{
                justifyContent: "space-between",
                textAlign: "left",
                padding: "8px 10px",
              }}
              onClick={() => playBuiltinSoundPreset(preset.id)}
            >
              <span style={{ fontWeight: 700, fontSize: "12px" }}>
                {preset.shortLabel}
              </span>
              <span
                style={{
                  fontSize: "10px",
                  color: "var(--accent-terracotta)",
                  textTransform: "uppercase",
                }}
              >
                Tester
              </span>
            </button>
          ))}
        </div>
      </section>

      {/* 2. MODERATION DE LA BOITE A MEMES */}
      <section className="card">
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "8px",
          }}
        >
          <div>
            <span className="eyebrow">Boîte à Memes (/memes)</span>
            <h2 className="section-title" style={{ marginTop: "4px" }}>
              Modération des Memes ({bank.items.length})
            </h2>
          </div>

          <button
            type="button"
            className="btn btn-sm btn-secondary"
            onClick={() => {
              const next = !bank.moderationRequired;
              setMemeModerationRequired(next);
              let msg = "Publication directe des memes activée.";
              if (next) {
                msg =
                  "Validation modérateur obligatoire avant affichage sur /live.";
              }
              props.onFeedback(msg, "ok");
            }}
          >
            {bank.moderationRequired && "Validation Admin : OBLIGATOIRE"}
            {!bank.moderationRequired && "Publication : DIRECTE"}
          </button>
        </div>

        <div
          style={{
            marginTop: "12px",
            display: "flex",
            flexDirection: "column",
            gap: "8px",
            maxHeight: "420px",
            overflowY: "auto",
          }}
        >
          {bank.items.map((meme) => (
            <div
              key={meme.id}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "10px",
                padding: "8px 10px",
                borderRadius: "8px",
                background: "var(--bg-surface-alt)",
                border: "1px solid var(--border-subtle)",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={meme.imageUrl}
                  alt={meme.caption}
                  width={44}
                  height={44}
                  style={{
                    borderRadius: "6px",
                    objectFit: "cover",
                    flexShrink: 0,
                  }}
                />
                <div style={{ minWidth: 0 }}>
                  <strong style={{ fontSize: "13px", display: "block" }}>
                    {meme.caption}
                  </strong>
                  <span style={{ fontSize: "11px", color: "var(--ink-muted)" }}>
                    Par {meme.authorName} · {meme.category} ·{" "}
                    {meme.status === "approved" && "Approuvé"}
                    {meme.status !== "approved" && "En attente"}
                  </span>
                </div>
              </div>

              <div style={{ display: "flex", gap: "6px", flexShrink: 0 }}>
                {meme.status === "pending" && (
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => {
                      approveCommunityMeme(meme.id);
                      props.onFeedback("Meme approuvé pour /live !", "ok");
                    }}
                  >
                    <CheckIcon size={13} />
                    <span>Valider</span>
                  </button>
                )}

                {!meme.isBuiltin && (
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost-danger"
                    onClick={() => {
                      deleteCommunityMeme(meme.id);
                      props.onFeedback("Meme supprimé.", "ok");
                    }}
                  >
                    Supprimer
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
