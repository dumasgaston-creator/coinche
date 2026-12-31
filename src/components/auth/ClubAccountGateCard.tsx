"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { useClubAccount } from "@/lib/auth/use-club-account";
import {
  authenticateWithFaceIdPasskey,
  hasSavedPasskeyOnDevice,
  isWebAuthnFaceIdSupported,
  registerFaceIdPasskey,
} from "@/lib/auth/webauthn-client";
import { claimGuestProfileForConnectedAccount } from "@/lib/casual/casual-store";
import { useCasualGamesStore } from "@/lib/casual/use-casual-store";
import { resolveCanonicalPlayerName } from "@/lib/casual/player-aliases";
import { normalizeComparisonKey } from "@/lib/security/sanitize";
import {
  linkClubAccountToTeamSlotInStore,
  type UnifiedTournamentState,
} from "@/lib/tournament/live-store";
import {
  buildExistingPlayerAssociationOptions,
  saveMyTeamIdToStorage,
  type ExistingPlayerAssociationOption,
} from "@/lib/tournament/player-lookup";
import { useTournamentStore } from "@/lib/tournament/use-tournament-store";
import { CheckIcon, LockIcon, UsersIcon } from "@/components/icons/Icons";
import { ProfileBadgesStrip } from "@/components/badges/ProfileBadgesStrip";

interface ClubAccountGateCardProps {
  title?: string;
  compact?: boolean;
  onSuccess?: () => void;
}

/**
 * Module d'inscription / connexion rapide (`pseudo + mot de passe` scrypt + Face ID / Touch ID WebAuthn).
 */
export function ClubAccountGateCard(props: ClubAccountGateCardProps) {
  const {
    account,
    verifiedPseudos,
    loading,
    register,
    login,
    updateProfile,
    logout,
    refresh,
  } = useClubAccount();
  const { state: tournamentState } = useTournamentStore();
  const {
    games: casualGames,
    directory: playerDirectory,
    archivedTournaments,
    playerAliases,
  } = useCasualGamesStore();

  const [mode, setMode] = useState<"login" | "register">("login");
  const [pseudo, setPseudo] = useState<string>("");
  const [firstName, setFirstName] = useState<string>("");
  const [password, setPassword] = useState<string>("");
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [editingProfile, setEditingProfile] = useState<boolean>(false);
  const [associatingNameOpen, setAssociatingNameOpen] =
    useState<boolean>(false);
  const [existingSearchQuery, setExistingSearchQuery] = useState<string>("");
  const [selectedExistingOption, setSelectedExistingOption] =
    useState<ExistingPlayerAssociationOption | null>(null);
  const [associatingBusy, setAssociatingBusy] = useState<boolean>(false);
  const [editPseudo, setEditPseudo] = useState<string>("");
  const [editFirstName, setEditFirstName] = useState<string>("");
  const [savingProfile, setSavingProfile] = useState<boolean>(false);
  const [faceIdSupported, setFaceIdSupported] = useState<boolean>(false);
  const [faceIdSaved, setFaceIdSaved] = useState<boolean>(false);
  const [faceIdBusy, setFaceIdBusy] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);

  const archivedSnapshots = useMemo(() => {
    const out: UnifiedTournamentState[] = [];
    for (const arch of archivedTournaments) {
      if (arch.snapshotState !== undefined && arch.snapshotState !== null) {
        out.push(arch.snapshotState);
      }
    }
    return out;
  }, [archivedTournaments]);

  const existingPlayerOptions = useMemo(() => {
    return buildExistingPlayerAssociationOptions({
      tournamentState,
      archivedSnapshots,
      casualGames,
      directory: playerDirectory,
      verifiedPseudos,
      currentAccountPseudo: account?.pseudo ?? null,
    });
  }, [
    tournamentState,
    archivedSnapshots,
    casualGames,
    playerDirectory,
    verifiedPseudos,
    account,
  ]);

  const filteredExistingOptions = useMemo(() => {
    const q = normalizeComparisonKey(existingSearchQuery);
    if (q.length === 0) {
      return existingPlayerOptions.slice(0, 12);
    }
    return existingPlayerOptions
      .filter((opt) => {
        const nameMatch = normalizeComparisonKey(opt.rawName).includes(q);
        const partnerMatch =
          opt.partnerName !== null &&
          normalizeComparisonKey(opt.partnerName).includes(q);
        const pseudoMatch = normalizeComparisonKey(opt.suggestedPseudo).includes(
          q,
        );
        return nameMatch || partnerMatch || pseudoMatch;
      })
      .slice(0, 12);
  }, [existingPlayerOptions, existingSearchQuery]);

  async function handleAssociateExistingForLoggedIn(
    option: ExistingPlayerAssociationOption,
  ) {
    if (account === null) {
      return;
    }
    setErrorMsg(null);
    setOkMsg(null);
    setAssociatingBusy(true);

    const actionsSummary: string[] = [];

    if (option.teamId !== null && option.teamSlot !== null) {
      const linkRes = await linkClubAccountToTeamSlotInStore({
        teamId: option.teamId,
        slot: option.teamSlot,
        accountPseudo: account.pseudo,
      });
      if (!linkRes.ok) {
        setAssociatingBusy(false);
        setErrorMsg(linkRes.error ?? "Impossible d'associer ce binôme.");
        return;
      }
      saveMyTeamIdToStorage(option.teamId);
      let partnerSuffix = "";
      if (option.partnerName !== null) {
        partnerSuffix = ` (avec ${option.partnerName})`;
      }
      actionsSummary.push(`associé à ${option.rawName}${partnerSuffix}`);
    }

    const optNorm = normalizeComparisonKey(option.guestNameToClaim);
    const accNorm = normalizeComparisonKey(account.pseudo);
    if (optNorm.length >= 2 && optNorm !== accNorm) {
      const claimRes = await claimGuestProfileForConnectedAccount({
        guestName: option.guestNameToClaim,
        targetPseudo: account.pseudo,
      });
      if (claimRes.ok) {
        actionsSummary.push("parties fusionnées");
      }
    }

    setAssociatingBusy(false);
    setAssociatingNameOpen(false);
    setExistingSearchQuery("");
    if (actionsSummary.length > 0) {
      setOkMsg(`Compte @${account.pseudo} ${actionsSummary.join(" · ")} !`);
    } else {
      setOkMsg(`Ton compte est déjà associé au nom ${option.suggestedPseudo}.`);
    }
  }

  useEffect(() => {
    setFaceIdSupported(isWebAuthnFaceIdSupported());
    setFaceIdSaved(hasSavedPasskeyOnDevice("player"));
    if (account !== null) {
      setEditPseudo(account.pseudo);
      setEditFirstName(account.firstName);
    }
  }, [account]);

  async function handleSaveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMsg(null);
    setOkMsg(null);
    const nextPseudo = editPseudo.trim();
    const nextFirstName = editFirstName.trim();
    if (nextPseudo.length < 2 || nextFirstName.length < 2) {
      setErrorMsg("Pseudo et prénom requis (min. 2 caractères).");
      return;
    }
    setSavingProfile(true);
    const res = await updateProfile({
      pseudo: nextPseudo,
      firstName: nextFirstName,
    });
    setSavingProfile(false);
    if (!res.ok) {
      setErrorMsg(res.error);
      return;
    }
    setEditingProfile(false);
    setOkMsg("Nom et pseudo mis à jour ! Tes parties et points sont conservés.");
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMsg(null);
    setOkMsg(null);
    setSubmitting(true);

    if (mode === "register") {
      const chosenOption = selectedExistingOption;
      let linkedGuestName: string | undefined = undefined;
      if (chosenOption !== null) {
        linkedGuestName = chosenOption.guestNameToClaim;
      }

      const res = await register({
        pseudo: pseudo.trim(),
        firstName: firstName.trim(),
        password,
        linkedGuestName,
      });
      setSubmitting(false);
      if (!res.ok) {
        setErrorMsg(res.error);
        return;
      }

      if (
        chosenOption !== null &&
        chosenOption.teamId !== null &&
        chosenOption.teamSlot !== null
      ) {
        await linkClubAccountToTeamSlotInStore({
          teamId: chosenOption.teamId,
          slot: chosenOption.teamSlot,
          accountPseudo: pseudo.trim(),
        });
        saveMyTeamIdToStorage(chosenOption.teamId);
      }

      setPassword("");
      setSelectedExistingOption(null);
      setExistingSearchQuery("");
      setOkMsg("Compte créé et associé à ton nom !");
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
            <Link
              href={`/joueur/${encodeURIComponent(
                normalizeComparisonKey(
                  resolveCanonicalPlayerName(account.pseudo, playerAliases),
                ),
              )}`}
              className="btn btn-sm btn-primary"
              onClick={() => {
                if (props.onSuccess !== undefined) {
                  props.onSuccess();
                }
              }}
            >
              <span>Mon profil &amp; Récap</span>
            </Link>
            {existingPlayerOptions.length > 0 && (
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                onClick={() => {
                  setErrorMsg(null);
                  setOkMsg(null);
                  setEditingProfile(false);
                  setAssociatingNameOpen((prev) => !prev);
                }}
              >
                {associatingNameOpen && "Fermer association"}
                {!associatingNameOpen && "Associer un nom existant"}
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm btn-secondary"
              onClick={() => {
                setEditPseudo(account.pseudo);
                setEditFirstName(account.firstName);
                setErrorMsg(null);
                setOkMsg(null);
                setAssociatingNameOpen(false);
                setEditingProfile((prev) => !prev);
              }}
            >
              {editingProfile && "Fermer"}
              {!editingProfile && "Modifier mon nom"}
            </button>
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

        <ProfileBadgesStrip account={account} />

        {associatingNameOpen && (
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "8px",
              padding: "10px",
              borderRadius: "10px",
              backgroundColor: "var(--bg-surface)",
              border: "1.5px solid var(--accent-amber)",
            }}
          >
            <span
              style={{
                fontSize: "12px",
                color: "var(--ink-secondary)",
                fontWeight: 600,
              }}
            >
              Choisis ton prénom déjà présent dans le tournoi ou au BAR. En cas
              de doublon de prénom, ton partenaire est affiché pour savoir
              lequel est le tien :
            </span>
            <input
              type="search"
              className="field-input"
              style={{ minHeight: "38px", fontSize: "13px" }}
              placeholder="Filtrer par prénom ou partenaire (ex. Mathis, Maxence)..."
              value={existingSearchQuery}
              onChange={(e) => setExistingSearchQuery(e.target.value)}
            />
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: "5px",
                maxHeight: "220px",
                overflowY: "auto",
              }}
            >
              {filteredExistingOptions.length === 0 && (
                <span style={{ fontSize: "12px", color: "var(--ink-muted)" }}>
                  Aucun nom correspondant trouvé.
                </span>
              )}
              {filteredExistingOptions.map((opt) => {
                const isTakenByOther =
                  opt.alreadyLinkedAccount !== null &&
                  normalizeComparisonKey(opt.alreadyLinkedAccount) !==
                    normalizeComparisonKey(account.pseudo);
                const isMine =
                  opt.alreadyLinkedAccount !== null &&
                  normalizeComparisonKey(opt.alreadyLinkedAccount) ===
                    normalizeComparisonKey(account.pseudo);

                let partnerText = opt.sourceLabel;
                if (opt.partnerName !== null) {
                  partnerText = `Joue avec ${opt.partnerName} · ${opt.sourceLabel}`;
                }
                let rowCursor = "pointer";
                let rowOpacity = 1;
                if (isTakenByOther) {
                  rowCursor = "not-allowed";
                  rowOpacity = 0.55;
                }

                return (
                  <button
                    key={opt.optionId}
                    type="button"
                    disabled={associatingBusy || isTakenByOther}
                    onClick={() => {
                      void handleAssociateExistingForLoggedIn(opt);
                    }}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "8px",
                      padding: "8px 10px",
                      borderRadius: "8px",
                      border: "1px solid var(--border-strong)",
                      backgroundColor: "var(--bg-card)",
                      color: "var(--ink-primary)",
                      textAlign: "left",
                      cursor: rowCursor,
                      opacity: rowOpacity,
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "6px",
                          flexWrap: "wrap",
                        }}
                      >
                        <strong style={{ fontSize: "14px" }}>{opt.rawName}</strong>
                        {opt.isDuplicateFirstName && opt.duplicateIndex !== null && (
                          <span
                            className="badge badge-amber"
                            style={{ fontSize: "10px", padding: "1px 6px" }}
                          >
                            Prénom #{opt.duplicateIndex} · avec{" "}
                            {opt.partnerName ?? "?"}
                          </span>
                        )}
                      </div>
                      <div
                        style={{
                          fontSize: "11.5px",
                          color: "var(--ink-secondary)",
                        }}
                      >
                        {partnerText}
                      </div>
                    </div>

                    {isMine && (
                      <span className="badge badge-pass" style={{ fontSize: "10px" }}>
                        Associé
                      </span>
                    )}
                    {isTakenByOther && (
                      <span className="badge badge-neutral" style={{ fontSize: "10px" }}>
                        Pris (@{opt.alreadyLinkedAccount})
                      </span>
                    )}
                    {!isMine && !isTakenByOther && (
                      <span className="badge badge-amber" style={{ fontSize: "10.5px" }}>
                        C&apos;est moi
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {editingProfile && (
          <form
            onSubmit={(e) => {
              void handleSaveProfile(e);
            }}
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "8px",
              padding: "10px",
              borderRadius: "10px",
              backgroundColor: "var(--bg-surface)",
              border: "1px solid var(--border-strong)",
            }}
            noValidate
          >
            <span
              style={{
                fontSize: "12px",
                color: "var(--ink-secondary)",
                fontWeight: 600,
              }}
            >
              Modifier ton pseudo (unique) ou ton prénom. Tes anciennes parties
              et tes points au classement seront automatiquement transférés.
            </span>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))",
                gap: "8px",
              }}
            >
              <label style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                <span style={{ fontSize: "11px", fontWeight: 700, color: "var(--ink-muted)" }}>
                  Pseudo (affiché au classement)
                </span>
                <input
                  type="text"
                  className="field-input"
                  value={editPseudo}
                  maxLength={40}
                  onChange={(e) => setEditPseudo(e.target.value)}
                  required
                />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                <span style={{ fontSize: "11px", fontWeight: 700, color: "var(--ink-muted)" }}>
                  Prénom
                </span>
                <input
                  type="text"
                  className="field-input"
                  value={editFirstName}
                  maxLength={40}
                  onChange={(e) => setEditFirstName(e.target.value)}
                  required
                />
              </label>
            </div>
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              <button
                type="submit"
                className="btn btn-sm btn-primary"
                disabled={savingProfile}
              >
                {savingProfile && "Enregistrement..."}
                {!savingProfile && "Enregistrer"}
              </button>
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                disabled={savingProfile}
                onClick={() => {
                  setEditingProfile(false);
                  setErrorMsg(null);
                }}
              >
                Annuler
              </button>
            </div>
          </form>
        )}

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
        {mode === "register" && existingPlayerOptions.length > 0 && (
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "6px",
              padding: "10px",
              borderRadius: "10px",
              backgroundColor: "var(--bg-surface-alt)",
              border: "1px solid var(--border-strong)",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "8px",
                flexWrap: "wrap",
              }}
            >
              <span
                style={{
                  fontSize: "12px",
                  fontWeight: 700,
                  color: "var(--ink-primary)",
                }}
              >
                Associer mon compte à un nom déjà existant (recommandé)
              </span>
              {selectedExistingOption !== null && (
                <button
                  type="button"
                  className="btn btn-sm btn-secondary"
                  style={{ minHeight: "26px", padding: "0 8px", fontSize: "11px" }}
                  onClick={() => {
                    setSelectedExistingOption(null);
                    setPseudo("");
                    setFirstName("");
                  }}
                >
                  Changer
                </button>
              )}
            </div>

            {selectedExistingOption !== null && (
              <div className="banner banner-pass" role="status" style={{ padding: "6px 10px", fontSize: "12px" }}>
                <CheckIcon size={14} style={{ flexShrink: 0 }} />
                <span>
                  Nom sélectionné : <strong>{selectedExistingOption.suggestedPseudo}</strong>
                  {selectedExistingOption.partnerName !== null &&
                    ` · joue avec ${selectedExistingOption.partnerName}`}
                </span>
              </div>
            )}

            {selectedExistingOption === null && (
              <>
                <input
                  type="search"
                  className="field-input"
                  style={{ minHeight: "36px", fontSize: "13px" }}
                  placeholder="Tape ton prénom (ex. Mathis, Maxence, Gaston)..."
                  value={existingSearchQuery}
                  onChange={(e) => setExistingSearchQuery(e.target.value)}
                />
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: "5px",
                    maxHeight: "175px",
                    overflowY: "auto",
                  }}
                >
                  {filteredExistingOptions.map((opt) => {
                    const isAlreadyTaken = opt.alreadyLinkedAccount !== null;
                    let subLabel = opt.sourceLabel;
                    if (opt.partnerName !== null) {
                      subLabel = `Joue avec ${opt.partnerName} · ${opt.sourceLabel}`;
                    }
                    let itemCursor = "pointer";
                    let itemOpacity = 1;
                    if (isAlreadyTaken) {
                      itemCursor = "not-allowed";
                      itemOpacity = 0.55;
                    }
                    return (
                      <button
                        key={opt.optionId}
                        type="button"
                        disabled={isAlreadyTaken}
                        onClick={() => {
                          setSelectedExistingOption(opt);
                          setPseudo(opt.suggestedPseudo);
                          setFirstName(opt.firstName);
                          setErrorMsg(null);
                        }}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: "8px",
                          padding: "7px 10px",
                          borderRadius: "8px",
                          border: "1px solid var(--border-subtle)",
                          backgroundColor: "var(--bg-card)",
                          color: "var(--ink-primary)",
                          textAlign: "left",
                          cursor: itemCursor,
                          opacity: itemOpacity,
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: "6px",
                              flexWrap: "wrap",
                            }}
                          >
                            <strong style={{ fontSize: "13.5px" }}>
                              {opt.rawName}
                            </strong>
                            {opt.isDuplicateFirstName &&
                              opt.duplicateIndex !== null && (
                                <span
                                  className="badge badge-amber"
                                  style={{ fontSize: "10px", padding: "1px 6px" }}
                                >
                                  Prénom #{opt.duplicateIndex} · avec{" "}
                                  {opt.partnerName ?? "?"}
                                </span>
                              )}
                          </div>
                          <div
                            style={{
                              fontSize: "11px",
                              color: "var(--ink-secondary)",
                            }}
                          >
                            {subLabel}
                          </div>
                        </div>
                        {isAlreadyTaken && (
                          <span
                            className="badge badge-neutral"
                            style={{ fontSize: "10px" }}
                          >
                            Déjà pris
                          </span>
                        )}
                        {!isAlreadyTaken && (
                          <span
                            className="badge badge-amber"
                            style={{ fontSize: "10.5px" }}
                          >
                            Choisir
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        )}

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
