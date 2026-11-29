"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useClubAccount } from "@/lib/auth/use-club-account";
import {
  authenticateWithFaceIdPasskey,
  hasSavedPasskeyOnDevice,
  isWebAuthnFaceIdSupported,
  registerFaceIdPasskey,
} from "@/lib/auth/webauthn-client";
import { CheckIcon, LockIcon, UsersIcon } from "@/components/icons/Icons";

interface ClubAccountGateCardProps {
  title?: string;
  compact?: boolean;
  onSuccess?: () => void;
}

/**
 * Module d'inscription / connexion rapide (`pseudo + mot de passe` scrypt + Face ID / Touch ID WebAuthn).
 */
export function ClubAccountGateCard(props: ClubAccountGateCardProps) {
  const { account, loading, register, login, logout, refresh } =
    useClubAccount();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [pseudo, setPseudo] = useState<string>("");
  const [firstName, setFirstName] = useState<string>("");
  const [password, setPassword] = useState<string>("");
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [faceIdSupported, setFaceIdSupported] = useState<boolean>(false);
  const [faceIdSaved, setFaceIdSaved] = useState<boolean>(false);
  const [faceIdBusy, setFaceIdBusy] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);

  useEffect(() => {
    setFaceIdSupported(isWebAuthnFaceIdSupported());
    setFaceIdSaved(hasSavedPasskeyOnDevice("player"));
  }, [account]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMsg(null);
    setOkMsg(null);
    setSubmitting(true);

    if (mode === "register") {
      const res = await register({
        pseudo: pseudo.trim(),
        firstName: firstName.trim(),
        password,
      });
      setSubmitting(false);
      if (!res.ok) {
        setErrorMsg(res.error);
        return;
      }
      setPassword("");
      setOkMsg("Compte créé !");
      if (props.onSuccess !== undefined) {
        props.onSuccess();
      }
      return;
    }

    const res = await login({
      pseudo: pseudo.trim(),
      password,
    });
    setSubmitting(false);
    if (!res.ok) {
      setErrorMsg(res.error);
      return;
    }
    setPassword("");
    setOkMsg("Connecté !");
    if (props.onSuccess !== undefined) {
      props.onSuccess();
    }
  }

  async function handleActivateFaceId() {
    setErrorMsg(null);
    setOkMsg(null);
    setFaceIdBusy(true);
    const res = await registerFaceIdPasskey("player");
    setFaceIdBusy(false);
    if (!res.ok) {
      setErrorMsg(res.message);
      return;
    }
    setFaceIdSaved(true);
    setOkMsg(res.message);
  }

  async function handleLoginWithFaceId() {
    setErrorMsg(null);
    setOkMsg(null);
    setFaceIdBusy(true);
    const res = await authenticateWithFaceIdPasskey("player");
    setFaceIdBusy(false);
    if (!res.ok) {
      setErrorMsg(res.message);
      return;
    }
    await refresh();
    setOkMsg(res.message);
    if (props.onSuccess !== undefined) {
      props.onSuccess();
    }
  }

  if (loading) {
    return null;
  }

  if (account !== null) {
    let faceIdBtnText = "Activer Face ID";
    if (faceIdSaved) {
      faceIdBtnText = "Face ID actif";
    }
    if (faceIdBusy) {
      faceIdBtnText = "Face ID...";
    }

    return (
      <div
        className="card-alt"
        style={{
          display: "flex",
          flexDirection: "column",
          gap: "8px",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "10px",
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <span className="badge badge-pass">
              <CheckIcon size={12} />
              <span>Vérifié</span>
            </span>
            <strong style={{ fontSize: "14px" }}>{account.pseudo}</strong>
            <span style={{ fontSize: "12px", color: "var(--ink-muted)" }}>
              ({account.firstName})
            </span>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
            {faceIdSupported && (
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                disabled={faceIdBusy}
                onClick={() => {
                  void handleActivateFaceId();
                }}
              >
                <LockIcon size={13} />
                <span>{faceIdBtnText}</span>
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm btn-secondary"
              onClick={() => {
                void logout();
              }}
            >
              Déconnexion
            </button>
          </div>
        </div>

        {okMsg !== null && (
          <div className="banner banner-pass" role="status">
            <span>{okMsg}</span>
          </div>
        )}
        {errorMsg !== null && (
          <div className="banner banner-fail" role="alert">
            <span>{errorMsg}</span>
          </div>
        )}
      </div>
    );
  }

  let heading = "Connexion compte Coinch'Eirb";
  if (props.title !== undefined) {
    heading = props.title;
  }

  let submitLabel = "Me connecter";
  if (mode === "register") {
    submitLabel = "Créer mon compte";
  }
  if (submitting) {
    submitLabel = "Vérification...";
  }

  return (
    <section className="card-ruled" aria-label={heading}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "10px",
          flexWrap: "wrap",
          marginBottom: "10px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <LockIcon size={15} />
          <strong style={{ fontSize: "14px" }}>{heading}</strong>
        </div>

        <div className="segmented" style={{ maxWidth: "220px" }}>
          <button
            type="button"
            className="segmented-btn"
            data-active={String(mode === "login")}
            onClick={() => {
              setMode("login");
              setErrorMsg(null);
            }}
          >
            Connexion
          </button>
          <button
            type="button"
            className="segmented-btn"
            data-active={String(mode === "register")}
            onClick={() => {
              setMode("register");
              setErrorMsg(null);
            }}
          >
            Créer
          </button>
        </div>
      </div>

      <form
        onSubmit={(e) => {
          void handleSubmit(e);
        }}
        style={{ display: "flex", flexDirection: "column", gap: "8px" }}
        noValidate
      >
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
            gap: "8px",
          }}
        >
          <input
            type="text"
            className="field-input"
            placeholder="Pseudo"
            maxLength={40}
            value={pseudo}
            onChange={(e) => setPseudo(e.target.value)}
            required
          />
          {mode === "register" && (
            <input
              type="text"
              className="field-input"
              placeholder="Prénom"
              maxLength={40}
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              required
            />
          )}
          <input
            type="password"
            className="field-input"
            placeholder="Mot de passe"
            maxLength={100}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </div>

        {errorMsg !== null && (
          <div className="banner banner-fail" role="alert">
            {errorMsg}
          </div>
        )}
        {okMsg !== null && (
          <div className="banner banner-pass" role="status">
            <UsersIcon size={15} />
            <span>{okMsg}</span>
          </div>
        )}

        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
          <button
            type="submit"
            className="btn btn-primary btn-sm"
            disabled={submitting}
          >
            {submitLabel}
          </button>

          {faceIdSupported && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={faceIdBusy}
              onClick={() => {
                void handleLoginWithFaceId();
              }}
            >
              <LockIcon size={14} />
              <span>
                {faceIdBusy && "Face ID..."}
                {!faceIdBusy && "Face ID / Touch ID"}
              </span>
            </button>
          )}
        </div>
      </form>
    </section>
  );
}
