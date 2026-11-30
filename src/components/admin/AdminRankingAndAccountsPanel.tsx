"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  CASUAL_LOCAL_EVENT,
  CASUAL_STORE_KEY,
  INITIAL_ELO_RATING,
  PLAYER_DIRECTORY_STORE_KEY,
  computeCombinedAnnualLeaderboard,
  readCasualGames,
  readPlayerDirectory,
  type CasualGameRecord,
  type SchoolPlayerDirectoryEntry,
} from "@/lib/casual/casual-store";
import type {
  ArchivedTournamentItem,
  PlayerAdjustmentItem,
} from "@/lib/casual/use-casual-store";
import type { UnifiedTournamentState } from "@/lib/tournament/live-store";
import { CheckIcon, LockIcon, TrophyIcon, UsersIcon } from "@/components/icons/Icons";

interface AdminClubAccountRow {
  id: string;
  pseudo: string;
  firstName: string;
  schoolYear: string;
  createdAt: string;
}

interface BlockedBucketRow {
  bucketKey: string;
  attempts: number;
  blockedUntil: string | null;
}

interface AdminRankingAndAccountsPanelProps {
  tournamentState: UnifiedTournamentState;
  onFeedback: (msg: string, tone: "ok" | "error") => void;
}

/**
 * Onglet Admin « Classement, Comptes & IP » :
 * - Donne a l'Admin la main totale sur tous les joueurs du classement annuel (points, victoires, defaites)
 * - Permet de supprimer un compte joueur ou reinitialiser son mot de passe
 * - Permet de consulter/purger l'historique des parties libres BAR et d'archiver un tournoi mensuel
 * - Permet de bloquer une IP ou de lever tous les blocages IP en 1 clic.
 */
export function AdminRankingAndAccountsPanel(
  props: AdminRankingAndAccountsPanelProps,
) {
  const [subView, setSubView] = useState<
    "ranking" | "accounts" | "history" | "ideas" | "security"
  >("ranking");
  const [loading, setLoading] = useState<boolean>(true);
  const [accounts, setAccounts] = useState<AdminClubAccountRow[]>([]);
  const [blockedBuckets, setBlockedBuckets] = useState<BlockedBucketRow[]>([]);
  const [directory, setDirectory] = useState<SchoolPlayerDirectoryEntry[]>([]);
  const [games, setGames] = useState<CasualGameRecord[]>([]);
  const [archivedTournaments, setArchivedTournaments] = useState<
    ArchivedTournamentItem[]
  >([]);
  const [adjustments, setAdjustments] = useState<PlayerAdjustmentItem[]>([]);
  const [feedbackIdeas, setFeedbackIdeas] = useState<
    Array<{ id: string; authorLabel: string; message: string; createdAt: string }>
  >([]);

  // Formulaire ajustement points joueur
  const [targetPlayerName, setTargetPlayerName] = useState<string>("");
  const [bonusPoints, setBonusPoints] = useState<string>("0");
  const [bonusWins, setBonusWins] = useState<string>("0");
  const [bonusLosses, setBonusLosses] = useState<string>("0");

  // Formulaire archivage tournoi mensuel
  const [archiveMonthLabel, setArchiveMonthLabel] = useState<string>(
    "Tournoi Décembre 2026",
  );
  const [archiveWinnerPair, setArchiveWinnerPair] = useState<string>("");
  const [archiveFinalistPair, setArchiveFinalistPair] = useState<string>("");

  // Formulaire blocage IP / Identifiant
  const [ipToBlock, setIpToBlock] = useState<string>("");

  const loadAdminData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/manage", {
        method: "GET",
        cache: "no-store",
      });
      if (res.ok) {
        const data = (await res.json()) as {
          accounts?: AdminClubAccountRow[];
          blockedBuckets?: BlockedBucketRow[];
          season?: {
            directory?: SchoolPlayerDirectoryEntry[];
            games?: CasualGameRecord[];
            archivedTournaments?: ArchivedTournamentItem[];
            adjustments?: PlayerAdjustmentItem[];
            feedbackIdeas?: Array<{
              id: string;
              authorLabel: string;
              message: string;
              createdAt: string;
            }>;
          };
        };
        setAccounts(data.accounts ?? []);
        setBlockedBuckets(data.blockedBuckets ?? []);

        const remoteDir = data.season?.directory ?? [];
        const localDir = readPlayerDirectory();
        const dirMap = new Map<string, SchoolPlayerDirectoryEntry>();
        for (const item of localDir) {
          dirMap.set(item.normalizedKey, item);
        }
        for (const item of remoteDir) {
          dirMap.set(item.normalizedKey, item);
        }
        setDirectory(Array.from(dirMap.values()));

        const remoteGames = data.season?.games ?? [];
        const localGames = readCasualGames();
        const gamesMap = new Map<string, CasualGameRecord>();
        for (const g of localGames) {
          gamesMap.set(g.id, g);
        }
        for (const g of remoteGames) {
          gamesMap.set(g.id, g);
        }
        setGames(Array.from(gamesMap.values()));

        setArchivedTournaments(data.season?.archivedTournaments ?? []);
        setAdjustments(data.season?.adjustments ?? []);
        setFeedbackIdeas(data.season?.feedbackIdeas ?? []);
      }
    } catch {
      // Ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAdminData();
  }, [loadAdminData]);

  async function postManageAction(payload: Record<string, unknown>) {
    try {
      const res = await fetch("/api/admin/manage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        message?: string;
        error?: string;
      } | null;
      if (!res.ok) {
        props.onFeedback(
          json?.error ?? "Action refusée par le serveur.",
          "error",
        );
        return;
      }
      if (payload.action === "delete_directory_player") {
        const keyToDelete = String(payload.playerKey ?? "").toLowerCase();
        const filteredDir = readPlayerDirectory().filter(
          (d) => d.normalizedKey !== keyToDelete,
        );
        const filteredGames = readCasualGames().filter((g) => {
          const names = [
            g.teamA[0].toLowerCase(),
            g.teamA[1].toLowerCase(),
            g.teamB[0].toLowerCase(),
            g.teamB[1].toLowerCase(),
          ];
          return !names.includes(keyToDelete);
        });
        window.localStorage.setItem(
          PLAYER_DIRECTORY_STORE_KEY,
          JSON.stringify(filteredDir),
        );
        window.localStorage.setItem(
          CASUAL_STORE_KEY,
          JSON.stringify(filteredGames),
        );
        window.dispatchEvent(new CustomEvent(CASUAL_LOCAL_EVENT));
      } else if (payload.action === "delete_casual_game") {
        const gId = String(payload.gameId ?? "");
        const filteredGames = readCasualGames().filter((g) => g.id !== gId);
        window.localStorage.setItem(
          CASUAL_STORE_KEY,
          JSON.stringify(filteredGames),
        );
        window.dispatchEvent(new CustomEvent(CASUAL_LOCAL_EVENT));
      } else if (
        payload.action === "resolve_dispute" ||
        payload.action === "send_player_warning"
      ) {
        const gId = String(payload.gameId ?? payload.resolveGameId ?? "");
        if (gId.length > 0) {
          const updatedGames = readCasualGames().map((g) => {
            if (g.id === gId) {
              return { ...g, disputeStatus: "resolved" as const };
            }
            return g;
          });
          window.localStorage.setItem(
            CASUAL_STORE_KEY,
            JSON.stringify(updatedGames),
          );
          window.dispatchEvent(new CustomEvent(CASUAL_LOCAL_EVENT));
        }
      } else if (payload.action === "adjust_player_stats") {
        window.dispatchEvent(new CustomEvent(CASUAL_LOCAL_EVENT));
      }

      props.onFeedback(json?.message ?? "Modification enregistrée.", "ok");
      await loadAdminData();
    } catch {
      props.onFeedback("Erreur réseau lors de la requête Admin.", "error");
    }
  }

  function handleAdjustPlayerSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (targetPlayerName.trim().length < 2) {
      return;
    }
    const pts = Number.parseInt(bonusPoints, 10) || 0;
    const wins = Number.parseInt(bonusWins, 10) || 0;
    const losses = Number.parseInt(bonusLosses, 10) || 0;

    void postManageAction({
      action: "adjust_player_stats",
      displayName: targetPlayerName.trim(),
      bonusPoints: pts,
      bonusWins: wins,
      bonusLosses: losses,
      note: "Correction Admin",
    });
  }

  function handleArchiveCurrentTournament(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const standings = props.tournamentState.teams.map((t, index) => ({
      rank: index + 1,
      pairLabel: `${t.player1Name} / ${t.player2Name}`,
      pointsScored: 500 - index * 15,
      matchesWon: 3,
      matchesLost: 1,
      stageLabel: "Tournoi officiel",
    }));

    let winner = archiveWinnerPair.trim();
    if (winner.length === 0 && standings[0] !== undefined) {
      winner = standings[0].pairLabel;
    }
    if (winner.length === 0) {
      winner = "Binôme Vainqueur";
    }

    let finalist = archiveFinalistPair.trim();
    if (finalist.length === 0 && standings[1] !== undefined) {
      finalist = standings[1].pairLabel;
    }
    if (finalist.length === 0) {
      finalist = "Binôme Finaliste";
    }

    void postManageAction({
      action: "archive_tournament",
      archive: {
        id: `arch-${Date.now()}`,
        title: props.tournamentState.tournament.title,
        monthLabel: archiveMonthLabel.trim() || "Tournoi Coinch'Eirb",
        eventDateLabel: props.tournamentState.tournament.eventDateLabel,
        winnerPairLabel: winner,
        finalistPairLabel: finalist,
        totalTeams: props.tournamentState.teams.length,
        totalDealsPlayed: props.tournamentState.matches.reduce(
          (acc, m) => acc + m.dealsPlayed,
          0,
        ),
        standings,
      },
    });
  }

  const baseStandings = computeCombinedAnnualLeaderboard(
    games,
    props.tournamentState,
    directory,
  );

  const disputedGamesCount = games.filter(
    (g) => g.disputeStatus === "open",
  ).length;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
      {/* SOUS-NAVIGATION INTERNE SUBTILE */}
      <div
        className="card"
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "10px",
          flexWrap: "wrap",
          padding: "12px 16px",
        }}
      >
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <button
            type="button"
            className="pool-pill-btn"
            data-active={String(subView === "ranking")}
            onClick={() => setSubView("ranking")}
          >
            <TrophyIcon size={14} />
            <span>Classement Général ({baseStandings.length})</span>
          </button>

          <button
            type="button"
            className="pool-pill-btn"
            data-active={String(subView === "accounts")}
            onClick={() => setSubView("accounts")}
          >
            <UsersIcon size={14} />
            <span>Comptes Joueurs ({accounts.length})</span>
          </button>

          <button
            type="button"
            className="pool-pill-btn"
            data-active={String(subView === "history")}
            onClick={() => setSubView("history")}
          >
            <span>
              Parties ({games.length}) &amp; Signalements ({disputedGamesCount})
            </span>
          </button>

          <button
            type="button"
            className="pool-pill-btn"
            data-active={String(subView === "ideas")}
            onClick={() => setSubView("ideas")}
          >
            <span>Idées site ({feedbackIdeas.length})</span>
          </button>

          <button
            type="button"
            className="pool-pill-btn"
            data-active={String(subView === "security")}
            onClick={() => setSubView("security")}
          >
            <LockIcon size={14} />
            <span>Sécurité &amp; IP ({blockedBuckets.length})</span>
          </button>
        </div>

        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn btn-sm btn-ghost-danger"
            onClick={() => {
              try {
                window.localStorage.removeItem(CASUAL_STORE_KEY);
                window.localStorage.removeItem(PLAYER_DIRECTORY_STORE_KEY);
                window.dispatchEvent(new CustomEvent(CASUAL_LOCAL_EVENT));
              } catch {
                // Ignore
              }
              void postManageAction({ action: "reset_all_season" });
            }}
          >
            Vider &amp; Remettre le Classement à zéro
          </button>

          <button
            type="button"
            className="btn btn-sm btn-secondary"
            onClick={() => {
              void loadAdminData();
            }}
          >
            Actualiser
          </button>
        </div>
      </div>

      {/* 1. GESTION DU CLASSEMENT GENERAL */}
      {subView === "ranking" && (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))",
            gap: "16px",
          }}
        >
          <section className="card-ruled">
            <span className="eyebrow">Contrôle total Bureau &amp; Anti-Triche</span>
            <h2 className="section-title" style={{ marginTop: "4px" }}>
              Bonus ou Sanction (Malus de points)
            </h2>
            <p style={{ fontSize: "13px", color: "var(--ink-secondary)", margin: "6px 0 12px" }}>
              Clique sur un joueur ou tape son nom pour lui retirer des points
              en cas de triche / alliance, ou ajuster son score.
            </p>

            <form
              onSubmit={handleAdjustPlayerSubmit}
              style={{ display: "flex", flexDirection: "column", gap: "10px" }}
            >
              <div>
                <label className="field-label">Nom / Prénom du joueur</label>
                <input
                  type="text"
                  className="field-input"
                  placeholder="Marque ton prénom ici"
                  value={targetPlayerName}
                  onChange={(e) => setTargetPlayerName(e.target.value)}
                  required
                />
              </div>

              <div
                style={{
                  display: "flex",
                  gap: "6px",
                  flexWrap: "wrap",
                  alignItems: "center",
                }}
              >
                <span style={{ fontSize: "11.5px", fontWeight: 700, color: "var(--ink-muted)" }}>
                  Sanctions rapides :
                </span>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost-danger"
                  onClick={() => setBonusPoints("-50")}
                >
                  -50 pts (Avertissement)
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost-danger"
                  onClick={() => setBonusPoints("-100")}
                >
                  -100 pts (Alliance)
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost-danger"
                  onClick={() => setBonusPoints("-250")}
                >
                  -250 pts (Triche)
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-secondary"
                  onClick={() => setBonusPoints("0")}
                >
                  0 pt (Reset)
                </button>
              </div>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr 1fr",
                  gap: "8px",
                }}
              >
                <div>
                  <label className="field-label">Bonus Points (+/-)</label>
                  <input
                    type="number"
                    className="field-input"
                    value={bonusPoints}
                    onChange={(e) => setBonusPoints(e.target.value)}
                  />
                </div>
                <div>
                  <label className="field-label">Bonus Victoires</label>
                  <input
                    type="number"
                    className="field-input"
                    value={bonusWins}
                    onChange={(e) => setBonusWins(e.target.value)}
                  />
                </div>
                <div>
                  <label className="field-label">Bonus Défaites</label>
                  <input
                    type="number"
                    className="field-input"
                    value={bonusLosses}
                    onChange={(e) => setBonusLosses(e.target.value)}
                  />
                </div>
              </div>

              <button type="submit" className="btn btn-primary">
                <CheckIcon size={16} />
                <span>Appliquer au Classement Général</span>
              </button>
            </form>
          </section>

          <section className="card">
            <h3 className="section-title">
              Joueurs présents au classement ({baseStandings.length})
            </h3>
            {loading && <p style={{ fontSize: "13px" }}>Chargement...</p>}
            <div
              style={{
                marginTop: "10px",
                display: "flex",
                flexDirection: "column",
                gap: "8px",
                maxHeight: "420px",
                overflowY: "auto",
              }}
            >
              {baseStandings.map((p) => {
                const adj = adjustments.find(
                  (a) => a.playerKey === p.playerKey,
                );
                const effectivePts = Math.max(
                  100,
                  p.annualPoints + (adj?.bonusPoints ?? 0),
                );
                const effectiveWins = Math.max(
                  0,
                  p.gamesWon + (adj?.bonusWins ?? 0),
                );
                const effectiveLosses = Math.max(
                  0,
                  p.gamesLost + (adj?.bonusLosses ?? 0),
                );
                let adjText = "";
                if (adj !== undefined && adj.bonusPoints !== 0) {
                  let sign = "";
                  if (adj.bonusPoints > 0) {
                    sign = "+";
                  }
                  adjText = ` (Malus/Bonus: ${sign}${adj.bonusPoints} Elo)`;
                }
                let rankBadgeText = `#${p.rank}`;
                if (!p.isPlaced) {
                  rankBadgeText = `Placement (${p.gamesPlayed}/3)`;
                }
                return (
                  <div
                    key={p.playerKey}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: "8px",
                      flexWrap: "wrap",
                      padding: "8px 10px",
                      borderRadius: "8px",
                      background: "var(--bg-surface-alt)",
                      border: "1px solid var(--border-subtle)",
                    }}
                  >
                    <div>
                      <strong>
                        {rankBadgeText} · {p.displayName}
                      </strong>
                      <div style={{ fontSize: "12px", color: "var(--ink-muted)" }}>
                        <strong style={{ color: "var(--ink-primary)" }}>
                          {effectivePts} Elo
                        </strong>{" "}
                        · {effectiveWins}V–{effectiveLosses}D
                        {adjText}
                      </div>
                    </div>

                    <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost-danger"
                        title="Infliger un malus de -50 Elo à ce joueur"
                        onClick={() => {
                          const currentBonus = adj?.bonusPoints ?? 0;
                          void postManageAction({
                            action: "adjust_player_stats",
                            displayName: p.displayName,
                            bonusPoints: currentBonus - 50,
                            bonusWins: adj?.bonusWins ?? 0,
                            bonusLosses: adj?.bonusLosses ?? 0,
                            note: "Sanction anti-triche (-50 Elo)",
                          });
                        }}
                      >
                        -50 Elo
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost-danger"
                        title="Remettre l'Elo de ce joueur à 1000 (neutre)"
                        onClick={() => {
                          void postManageAction({
                            action: "adjust_player_stats",
                            displayName: p.displayName,
                            bonusPoints: INITIAL_ELO_RATING - p.annualPoints,
                            bonusWins: adj?.bonusWins ?? 0,
                            bonusLosses: adj?.bonusLosses ?? 0,
                            note: "Remise à 1000 Elo par l'Admin",
                          });
                        }}
                      >
                        1000 Elo
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-secondary"
                        onClick={() => {
                          setTargetPlayerName(p.displayName);
                          setBonusPoints(String(adj?.bonusPoints ?? 0));
                          setBonusWins(String(adj?.bonusWins ?? 0));
                          setBonusLosses(String(adj?.bonusLosses ?? 0));
                        }}
                      >
                        Modifier
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost-danger"
                        onClick={() => {
                          void postManageAction({
                            action: "delete_directory_player",
                            playerKey: p.playerKey,
                          });
                        }}
                      >
                        Retirer
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* 2. GESTION DES COMPTES JOUEURS */}
      {subView === "accounts" && (
        <section className="card">
          <span className="eyebrow">Base Supabase · club_accounts</span>
          <h2 className="section-title" style={{ marginTop: "4px" }}>
            Comptes joueurs enregistrés ({accounts.length})
          </h2>
          <p style={{ fontSize: "13px", color: "var(--ink-secondary)", margin: "6px 0 12px" }}>
            Tu peux réinitialiser le mot de passe d&apos;un étudiant qui l&apos;a
            oublié ou supprimer un compte indésirable.
          </p>

          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            {accounts.length === 0 && (
              <p style={{ fontSize: "13px", color: "var(--ink-muted)" }}>
                Aucun compte enregistré dans Supabase pour le moment.
              </p>
            )}
            {accounts.map((acc) => (
              <div
                key={acc.id}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: "10px",
                  padding: "10px 12px",
                  borderRadius: "8px",
                  background: "var(--bg-surface-alt)",
                  border: "1px solid var(--border-subtle)",
                }}
              >
                <div>
                  <strong>@{acc.pseudo}</strong> ({acc.firstName})
                  <div style={{ fontSize: "11.5px", color: "var(--ink-muted)" }}>
                    Saison {acc.schoolYear} · ID {acc.id.slice(0, 12)}
                  </div>
                </div>

                <div style={{ display: "flex", gap: "6px" }}>
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    onClick={() => {
                      const nextPwd = window.prompt(
                        `Nouveau mot de passe pour @${acc.pseudo} (min. 6 caractères) :`,
                      );
                      if (nextPwd !== null && nextPwd.trim().length >= 6) {
                        void postManageAction({
                          action: "reset_account_password",
                          accountId: acc.id,
                          newPassword: nextPwd.trim(),
                        });
                      }
                    }}
                  >
                    Changer MDP
                  </button>

                  <button
                    type="button"
                    className="btn btn-sm btn-ghost-danger"
                    onClick={() => {
                      if (
                        window.confirm(
                          `Supprimer définitivement le compte @${acc.pseudo} ?`,
                        )
                      ) {
                        void postManageAction({
                          action: "delete_account",
                          accountId: acc.id,
                        });
                      }
                    }}
                  >
                    Supprimer
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 3. HISTORIQUE DES PARTIES & ARCHIVES TOURNOIS PRECEDENTS */}
      {subView === "history" && (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))",
            gap: "16px",
          }}
        >
          <section className="card-ruled">
            <span className="eyebrow">Onglet Tournois dans /classement</span>
            <h2 className="section-title" style={{ marginTop: "4px" }}>
              Publier un tournoi précédent
            </h2>
            <p style={{ fontSize: "13px", color: "var(--ink-secondary)", margin: "6px 0 12px" }}>
              Dès que tu archives un tournoi (ex. Tournoi Décembre, Tournoi
              Janvier), l&apos;onglet « Tournois » se déverrouille dans{" "}
              <code>/classement</code> avec tous ses résultats.
            </p>

            <form
              onSubmit={handleArchiveCurrentTournament}
              style={{ display: "flex", flexDirection: "column", gap: "8px" }}
            >
              <input
                type="text"
                className="field-input"
                placeholder="Nom du mois (ex. Tournoi Décembre 2026)"
                value={archiveMonthLabel}
                onChange={(e) => setArchiveMonthLabel(e.target.value)}
                required
              />
              <input
                type="text"
                className="field-input"
                placeholder="Marque ton prénom ici"
                value={archiveWinnerPair}
                onChange={(e) => setArchiveWinnerPair(e.target.value)}
              />
              <input
                type="text"
                className="field-input"
                placeholder="Binôme finaliste"
                value={archiveFinalistPair}
                onChange={(e) => setArchiveFinalistPair(e.target.value)}
              />
              <button type="submit" className="btn btn-primary">
                Archiver ce tournoi dans l&apos;historique
              </button>
            </form>

            {archivedTournaments.length > 0 && (
              <div style={{ marginTop: "12px", display: "flex", flexDirection: "column", gap: "6px" }}>
                {archivedTournaments.map((arch) => (
                  <div
                    key={arch.id}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      padding: "8px 10px",
                      borderRadius: "6px",
                      background: "var(--bg-surface-alt)",
                    }}
                  >
                    <div>
                      <strong>{arch.monthLabel}</strong>
                      <div style={{ fontSize: "11.5px", color: "var(--ink-muted)" }}>
                        Vainqueurs : {arch.winnerPairLabel}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost-danger"
                      onClick={() => {
                        void postManageAction({
                          action: "delete_archived_tournament",
                          archiveId: arch.id,
                        });
                      }}
                    >
                      Supprimer
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="card">
            <span className="eyebrow">
              Signalements anti-triche ({disputedGamesCount}) · Parties BAR ({games.length})
            </span>
            <h3 className="section-title" style={{ marginTop: "4px" }}>
              Parties BAR &amp; Contestations de points
            </h3>
            <p style={{ fontSize: "12.5px", color: "var(--ink-secondary)", margin: "4px 0 10px" }}>
              Les parties signalées par un joueur (triche ou perte de points
              injuste) apparaissent en rouge. Supprime la partie pour rendre
              automatiquement les points perdus.
            </p>
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: "8px",
                maxHeight: "420px",
                overflowY: "auto",
              }}
            >
              {games.length === 0 && (
                <p style={{ fontSize: "13px", color: "var(--ink-muted)" }}>
                  Aucune partie libre enregistrée pour le moment.
                </p>
              )}
              {games.map((g) => {
                const isDisputed = g.disputeStatus === "open";
                let cardBorder = "1px solid var(--border-subtle)";
                let cardBg = "var(--bg-surface-alt)";
                if (isDisputed) {
                  cardBorder = "1.5px solid #C8342B";
                  cardBg = "rgba(200, 52, 43, 0.07)";
                }

                return (
                  <div
                    key={g.id}
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: "6px",
                      padding: "10px 12px",
                      borderRadius: "8px",
                      background: cardBg,
                      border: cardBorder,
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: "8px",
                        flexWrap: "wrap",
                      }}
                    >
                      <div style={{ fontSize: "13px" }}>
                        <strong>
                          {g.teamA[0]} &amp; {g.teamA[1]}
                        </strong>{" "}
                        ({g.scoreA}) vs{" "}
                        <strong>
                          {g.teamB[0]} &amp; {g.teamB[1]}
                        </strong>{" "}
                        ({g.scoreB})
                        {g.createdByPseudo !== undefined &&
                          g.createdByPseudo !== null && (
                            <span
                              style={{
                                marginLeft: "6px",
                                fontSize: "11.5px",
                                color: "var(--ink-muted)",
                              }}
                            >
                              · créée par {g.createdByPseudo}
                            </span>
                          )}
                      </div>

                      <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                        {isDisputed &&
                          g.createdByPseudo !== undefined &&
                          g.createdByPseudo !== null && (
                            <>
                              <button
                                type="button"
                                className="btn btn-sm btn-secondary"
                                title="Envoyer un pop-up d'avertissement sans perte de points cette fois (prochaine fois -100 pts)"
                                onClick={() => {
                                  void postManageAction({
                                    action: "send_player_warning",
                                    targetName: g.createdByPseudo ?? "Joueur",
                                    kind: "cheat_warning",
                                    resolveGameId: g.id,
                                  });
                                }}
                              >
                                Avertir créateur (0 pt · prochaine fois -100)
                              </button>

                              <button
                                type="button"
                                className="btn btn-sm btn-ghost-danger"
                                onClick={() => {
                                  void postManageAction({
                                    action: "adjust_player_stats",
                                    displayName: g.createdByPseudo ?? "Joueur",
                                    bonusPoints: -100,
                                    bonusWins: 0,
                                    bonusLosses: 0,
                                    note: "Sanction fausse partie (-100 pts)",
                                  });
                                  void postManageAction({
                                    action: "send_player_warning",
                                    targetName: g.createdByPseudo ?? "Joueur",
                                    kind: "penalty_notice",
                                  });
                                  void postManageAction({
                                    action: "delete_casual_game",
                                    gameId: g.id,
                                  });
                                }}
                              >
                                Sanctionner créateur (-100 pts) &amp; Annuler
                              </button>
                            </>
                          )}

                        {isDisputed &&
                          g.disputeBy !== undefined &&
                          g.disputeBy !== null && (
                            <button
                              type="button"
                              className="btn btn-sm btn-secondary"
                              style={{ borderColor: "#C8342B", color: "#C8342B" }}
                              title="Envoyer le pop-up ATTENTION au joueur qui a fait un faux signalement et clore le signalement"
                              onClick={() => {
                                void postManageAction({
                                  action: "send_player_warning",
                                  targetName: g.disputeBy ?? "Joueur",
                                  kind: "false_report_warning",
                                  resolveGameId: g.id,
                                });
                              }}
                            >
                              Faux signalement (Pop-up ATTENTION)
                            </button>
                          )}

                        {isDisputed && (
                          <button
                            type="button"
                            className="btn btn-sm btn-secondary"
                            onClick={() => {
                              void postManageAction({
                                action: "resolve_dispute",
                                gameId: g.id,
                              });
                            }}
                          >
                            Enlever le signalement
                          </button>
                        )}

                        <button
                          type="button"
                          className="btn btn-sm btn-ghost-danger"
                          onClick={() => {
                            void postManageAction({
                              action: "delete_casual_game",
                              gameId: g.id,
                            });
                          }}
                        >
                          {isDisputed && "Annuler partie (Rendre les points)"}
                          {!isDisputed && "Supprimer"}
                        </button>
                      </div>
                    </div>

                    {isDisputed && (
                      <div
                        style={{
                          fontSize: "12px",
                          fontWeight: 700,
                          color: "#C8342B",
                        }}
                      >
                        Signalé par {g.disputeBy ?? "un joueur"} : «{" "}
                        {g.disputeReason ?? "Score contesté"} »
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* 3B. BOITE A IDEES & DEMANDES DE MODIFICATION DU SITE */}
      {subView === "ideas" && (
        <section className="card-ruled">
          <span className="eyebrow">Retours des joueurs · Pop-up de fin de partie</span>
          <h2 className="section-title" style={{ marginTop: "4px" }}>
            Idées d&apos;amélioration &amp; demandes ({feedbackIdeas.length})
          </h2>
          <p style={{ fontSize: "13px", color: "var(--ink-secondary)", margin: "6px 0 12px" }}>
            Toutes les suggestions envoyées par les étudiants depuis le pop-up
            de partie s&apos;affichent ici.
          </p>

          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            {feedbackIdeas.length === 0 && (
              <p style={{ fontSize: "13px", color: "var(--ink-muted)" }}>
                Aucune idée reçue pour le moment.
              </p>
            )}
            {feedbackIdeas.map((idea) => (
              <div
                key={idea.id}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "flex-start",
                  gap: "10px",
                  flexWrap: "wrap",
                  padding: "10px 12px",
                  borderRadius: "10px",
                  background: "var(--bg-surface-alt)",
                  border: "1px solid var(--border-subtle)",
                }}
              >
                <div style={{ flex: "1 1 220px" }}>
                  <div style={{ fontSize: "11.5px", color: "var(--ink-muted)", fontWeight: 700 }}>
                    {idea.authorLabel} · {idea.createdAt.slice(0, 16).replace("T", " ")}
                  </div>
                  <p style={{ margin: "4px 0 0", fontSize: "13.5px", color: "var(--ink-primary)" }}>
                    {idea.message}
                  </p>
                </div>

                <button
                  type="button"
                  className="btn btn-sm btn-secondary"
                  onClick={() => {
                    void postManageAction({
                      action: "delete_feedback_idea",
                      feedbackId: idea.id,
                    });
                  }}
                >
                  Traitée ✓
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 4. SECURITE & BLOCAGES IP */}
      {subView === "security" && (
        <section className="card-ruled">
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "10px",
            }}
          >
            <div>
              <span className="eyebrow">Pare-feu Anti-Bruteforce</span>
              <h2 className="section-title" style={{ marginTop: "4px" }}>
                Gestion des adresses IP &amp; Verrouillages
              </h2>
            </div>

            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => {
                void postManageAction({ action: "unblock_all_ips" });
              }}
            >
              Débloquer toutes les IP
            </button>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (ipToBlock.trim().length >= 2) {
                void postManageAction({
                  action: "block_ip_label",
                  ipOrIdentifier: ipToBlock.trim(),
                });
                setIpToBlock("");
              }
            }}
            style={{
              marginTop: "12px",
              display: "flex",
              gap: "8px",
              flexWrap: "wrap",
            }}
          >
            <input
              type="text"
              className="field-input"
              style={{ flex: "1 1 200px" }}
              placeholder="IP ou identifiant à bloquer 24h"
              value={ipToBlock}
              onChange={(e) => setIpToBlock(e.target.value)}
            />
            <button type="submit" className="btn btn-sm btn-secondary">
              Bloquer 24h
            </button>
          </form>

          <div style={{ marginTop: "12px", display: "flex", flexDirection: "column", gap: "6px" }}>
            {blockedBuckets.map((b) => (
              <div
                key={b.bucketKey}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  padding: "8px 10px",
                  borderRadius: "6px",
                  background: "var(--bg-surface-alt)",
                  fontSize: "12px",
                }}
              >
                <code>{b.bucketKey}</code>
                <span>{b.attempts} essai(s)</span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
