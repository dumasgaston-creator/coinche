"use client";

import { useState, type FormEvent } from "react";
import { CheckIcon, XIcon } from "@/components/icons/Icons";

export const FEEDBACK_NEVER_SHOW_KEY = "coincheirb-feedback-popup-never";

export function isFeedbackPopupPermanentlyDismissed(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  try {
    return window.localStorage.getItem(FEEDBACK_NEVER_SHOW_KEY) === "true";
  } catch {
    return false;
  }
}

interface SiteFeedbackPopupProps {
  open: boolean;
  authorLabel: string;
  onClose: () => void;
  onNeverShowAgain: () => void;
}

/**
 * Pop-up discret affiche pendant ou a la fin d'une partie pour recueillir
 * les idees d'amelioration et demandes de modification du site Coinch'Eirb.
 */
export function SiteFeedbackPopup(props: SiteFeedbackPopupProps) {
  const [step, setStep] = useState<"ask" | "write" | "sent">("ask");
  const [message, setMessage] = useState<string>("");
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!props.open) {
    return null;
  }

  function handleDismissForever() {
    try {
      window.localStorage.setItem(FEEDBACK_NEVER_SHOW_KEY, "true");
    } catch {
      // Ignore
    }
    props.onNeverShowAgain();
  }

  async function handleSubmitIdea(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleaned = message.trim();
    if (cleaned.length < 3) {
      setErrorMsg("Écris au moins quelques mots avant d'envoyer.");
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/casual/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "submit_feedback",
          authorLabel: props.authorLabel,
          message: cleaned,
        }),
      });
      if (!res.ok) {
        setErrorMsg("Impossible d'envoyer pour le moment. Réessaie plus tard.");
        setSubmitting(false);
        return;
      }
      setSubmitting(false);
      setMessage("");
      setStep("sent");
    } catch {
      setErrorMsg("Erreur réseau lors de l'envoi.");
      setSubmitting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="site-feedback-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          props.onClose();
        }
      }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 90,
        backgroundColor: "rgba(22, 18, 16, 0.72)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "16px",
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: "430px",
          backgroundColor: "var(--bg-surface, #fffdf8)",
          color: "var(--ink-primary, #181310)",
          borderRadius: "20px",
          border: "2px solid #e8a628",
          padding: "22px",
          display: "flex",
          flexDirection: "column",
          gap: "14px",
          boxShadow: "0 22px 54px rgba(0, 0, 0, 0.52)",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "flex-start",
            justifyContent: "space-between",
            gap: "10px",
          }}
        >
          <div>
            <span className="eyebrow">Coinch&apos;Eirb · Boîte à idées</span>
            <h2
              id="site-feedback-title"
              className="font-display"
              style={{
                margin: "4px 0 0",
                fontSize: "24px",
                fontWeight: 800,
                textTransform: "uppercase",
                lineHeight: 1.04,
              }}
            >
              Une idée pour améliorer le site ?
            </h2>
          </div>

          <button
            type="button"
            onClick={props.onClose}
            aria-label="Fermer"
            style={{
              background: "transparent",
              border: "none",
              color: "var(--ink-muted)",
              cursor: "pointer",
              padding: "4px",
            }}
          >
            <XIcon size={18} />
          </button>
        </div>

        {step === "ask" && (
          <>
            <p
              style={{
                margin: 0,
                fontSize: "13.5px",
                color: "var(--ink-secondary)",
                lineHeight: 1.45,
              }}
            >
              Tu as remarqué un bug, une amélioration de design ou une
              fonctionnalité qui serait cool pour le BAR ou les tournois ?
            </p>

            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              <button
                type="button"
                className="btn btn-primary btn-full"
                style={{ borderRadius: "12px" }}
                onClick={() => setStep("write")}
              >
                <span>Oui, écrire une idée / modification</span>
              </button>

              <button
                type="button"
                className="btn btn-secondary btn-full"
                style={{ borderRadius: "12px" }}
                onClick={props.onClose}
              >
                <span>Non, pas maintenant</span>
              </button>

              <button
                type="button"
                onClick={handleDismissForever}
                style={{
                  marginTop: "2px",
                  background: "transparent",
                  border: "none",
                  color: "var(--ink-muted)",
                  fontSize: "12px",
                  fontWeight: 700,
                  cursor: "pointer",
                  padding: "6px",
                  textDecoration: "underline",
                }}
              >
                Ne plus afficher ce pop-up
              </button>
            </div>
          </>
        )}

        {step === "write" && (
          <form
            onSubmit={(e) => {
              void handleSubmitIdea(e);
            }}
            style={{ display: "flex", flexDirection: "column", gap: "10px" }}
            noValidate
          >
            <textarea
              className="field-input"
              rows={4}
              maxLength={600}
              style={{
                borderRadius: "12px",
                padding: "10px 12px",
                resize: "vertical",
                fontFamily: "var(--font-sans)",
                fontSize: "14px",
              }}
              placeholder="Ex. Ajouter un bouton pour..., corriger tel affichage sur iPhone..."
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              autoFocus
            />

            {errorMsg !== null && (
              <div className="banner banner-fail" role="alert">
                {errorMsg}
              </div>
            )}

            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={submitting}
                style={{ flex: 1, borderRadius: "12px" }}
              >
                <CheckIcon size={16} />
                <span>
                  {submitting && "Envoi..."}
                  {!submitting && "Envoyer au Bureau"}
                </span>
              </button>

              <button
                type="button"
                className="btn btn-secondary"
                style={{ borderRadius: "12px" }}
                onClick={() => setStep("ask")}
              >
                Retour
              </button>
            </div>

            <button
              type="button"
              onClick={handleDismissForever}
              style={{
                background: "transparent",
                border: "none",
                color: "var(--ink-muted)",
                fontSize: "12px",
                fontWeight: 700,
                cursor: "pointer",
                padding: "4px",
                textDecoration: "underline",
              }}
            >
              Ne plus afficher ce pop-up
            </button>
          </form>
        )}

        {step === "sent" && (
          <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
            <div className="banner banner-pass" role="status">
              <CheckIcon size={16} />
              <span>
                Merci ! Ton idée est enregistrée et visible par les admins
                Coinch&apos;Eirb.
              </span>
            </div>

            <button
              type="button"
              className="btn btn-primary btn-full"
              style={{ borderRadius: "12px" }}
              onClick={props.onClose}
            >
              Retourner à ma table
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
