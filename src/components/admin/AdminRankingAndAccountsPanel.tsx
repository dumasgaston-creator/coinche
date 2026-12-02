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
  type CasualDealRecord,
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

  // Edition directe d'un match (meme termine) + accordeon donnes + sanctions ciblees
  const [expandedAdminDealsGameId, setExpandedAdminDealsGameId] = useState<
    string | null
  >(null);
  const [editingGameId, setEditingGameId] = useState<string | null>(null);
  const [editScoreA, setEditScoreA] = useState<number>(0);
  const [editScoreB, setEditScoreB] = useState<number>(0);
  const [editDeals, setEditDeals] = useState<CasualDealRecord[]>([]);
  const [editResolveDispute, setEditResolveDispute] = useState<boolean>(true);

  const [sanctionGameId, setSanctionGameId] = useState<string | null>(null);
  const [sanctionTarget, setSanctionTarget] = useState<string>("");
  const [sanctionPenalty, setSanctionPenalty] = useState<string>("-50");
  const [sanctionKind, setSanctionKind] = useState<
    "cheat_warning" | "false_report_warning" | "penalty_notice"
  >("penalty_notice");
  const [sanctionNote, setSanctionNote] = useState<string>("");
  const [sanctionResolveDispute, setSanctionResolveDispute] =
    useState<boolean>(true);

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
      } else if (payload.action === "edit_casual_game_scores") {
        const gId = String(payload.gameId ?? "");
        const nextA = Number(payload.scoreA ?? 0);
        const nextB = Number(payload.scoreB ?? 0);
        const nextDealsPayload = payload.deals as CasualDealRecord[] | undefined;
        const shouldResolve = payload.resolveDispute === true;
        const nowIso = new Date().toISOString();
        const updatedGames = readCasualGames().map((g) => {
          if (g.id !== gId) {
            return g;
          }
          let nextWinner = g.winnerSide;
          if (g.status === "completed") {
            if (nextA > nextB) {
              nextWinner = "team_a";
            } else if (nextB > nextA) {
              nextWinner = "team_b";
            } else {
              nextWinner = null;
            }
          }
          let nextDispute = g.disputeStatus ?? null;
          if (shouldResolve) {
            nextDispute = "resolved";
          }
          return {
            ...g,
            scoreA: nextA,
            scoreB: nextB,
            deals: nextDealsPayload ?? g.deals,
            winnerSide: nextWinner,
            disputeStatus: nextDispute,
            adminEditedAt: nowIso,
          };
        });
        window.localStorage.setItem(
          CASUAL_STORE_KEY,
          JSON.stringify(updatedGames),
        );
        window.dispatchEvent(new CustomEvent(CASUAL_LOCAL_EVENT));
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
              Déplie les donnes d&apos;un match, modifie les points (même si le
              match est terminé) ou sanctionne au choix un joueur impliqué OU
              l&apos;auteur d&apos;un faux signalement.
            </p>
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: "10px",
                maxHeight: "620px",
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
                const isDealsExpanded = expandedAdminDealsGameId === g.id;
                const isEditingThis = editingGameId === g.id;
                const isSanctioningThis = sanctionGameId === g.id;

                let cardBorder = "1px solid var(--border-subtle)";
                let cardBg = "var(--bg-surface-alt)";
                if (isDisputed) {
                  cardBorder = "1.5px solid #C8342B";
                  cardBg = "rgba(200, 52, 43, 0.07)";
                }

                // Candidats sanctionnables : les 4 joueurs + le signaleur + le createur
                const targetCandidates: Array<{ label: string; value: string; role: string }> = [
                  { label: g.teamA[0], value: g.teamA[0], role: "Éq. A" },
                  { label: g.teamA[1], value: g.teamA[1], role: "Éq. A" },
                  { label: g.teamB[0], value: g.teamB[0], role: "Éq. B" },
                  { label: g.teamB[1], value: g.teamB[1], role: "Éq. B" },
                ];
                if (g.disputeBy !== undefined && g.disputeBy !== null && g.disputeBy.trim().length > 0) {
                  targetCandidates.push({
                    label: `Signaleur : ${g.disputeBy}`,
                    value: g.disputeBy,
                    role: "Signaleur",
                  });
                }

                return (
                  <div
                    key={g.id}
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: "8px",
                      padding: "11px 12px",
                      borderRadius: "10px",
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
                        <strong className="font-display tabular-nums" style={{ fontSize: "16px" }}>
                          ({g.scoreA} – {g.scoreB})
                        </strong>{" "}
                        <strong>
                          {g.teamB[0]} &amp; {g.teamB[1]}
                        </strong>
                        <span
                          style={{
                            marginLeft: "6px",
                            fontSize: "11px",
                            color: "var(--ink-muted)",
                          }}
                        >
                          · {g.status === "completed" && "Terminé"}
                          {g.status !== "completed" && "En cours"} · {g.deals.length} donne(s)
                          {g.createdByPseudo !== undefined &&
                            g.createdByPseudo !== null &&
                            ` · créée par ${g.createdByPseudo}`}
                        </span>
                      </div>

                      <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                        <button
                          type="button"
                          className="btn btn-sm btn-secondary"
                          onClick={() => {
                            if (isDealsExpanded) {
                              setExpandedAdminDealsGameId(null);
                            } else {
                              setExpandedAdminDealsGameId(g.id);
                            }
                          }}
                        >
                          {isDealsExpanded && `▲ Donnes (${g.deals.length})`}
                          {!isDealsExpanded && `▼ Donnes (${g.deals.length})`}
                        </button>

                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          onClick={() => {
                            if (isEditingThis) {
                              setEditingGameId(null);
                            } else {
                              setEditingGameId(g.id);
                              setEditScoreA(g.scoreA);
                              setEditScoreB(g.scoreB);
                              setEditDeals(g.deals.map((d) => ({ ...d })));
                              setEditResolveDispute(isDisputed);
                              setSanctionGameId(null);
                            }
                          }}
                        >
                          Éditer points
                        </button>

                        <button
                          type="button"
                          className="btn btn-sm btn-ghost-danger"
                          onClick={() => {
                            if (isSanctioningThis) {
                              setSanctionGameId(null);
                            } else {
                              setSanctionGameId(g.id);
                              setSanctionTarget(g.teamA[0]);
                              setSanctionPenalty("-50");
                              setSanctionKind("penalty_notice");
                              setSanctionNote("");
                              setSanctionResolveDispute(isDisputed);
                              setEditingGameId(null);
                            }
                          }}
                        >
                          Sanctionner
                        </button>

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
                            Clore signalement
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
                          {isDisputed && "Annuler partie"}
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
                        Signalé par {g.disputeBy ?? "un joueur"}
                        {g.disputeDealNumber !== undefined &&
                          g.disputeDealNumber !== null &&
                          ` (Donne #${g.disputeDealNumber})`}
                        {" : "}« {g.disputeReason ?? "Score contesté"} »
                      </div>
                    )}

                    {/* ACCORDEON SUIVI DES DONNES (LECTURE RAPIDE ADMIN) */}
                    {isDealsExpanded && (
                      <div
                        style={{
                          padding: "8px",
                          borderRadius: "8px",
                          background: "var(--bg-card)",
                          border: "1px solid var(--border-subtle)",
                          display: "flex",
                          flexDirection: "column",
                          gap: "4px",
                        }}
                      >
                        {g.deals.length === 0 && (
                          <span style={{ fontSize: "12px", color: "var(--ink-muted)" }}>
                            Aucune donne détaillée enregistrée.
                          </span>
                        )}
                        {g.deals.map((d) => {
                          const isFlagged =
                            isDisputed && g.disputeDealNumber === d.dealNumber;
                          let rowColor = "var(--ink-primary)";
                          let rowBg = "var(--bg-surface-alt)";
                          if (isFlagged) {
                            rowColor = "#C8342B";
                            rowBg = "rgba(200, 52, 43, 0.12)";
                          }
                          return (
                            <div
                              key={d.id}
                              className="tabular-nums"
                              style={{
                                display: "flex",
                                justifyContent: "space-between",
                                gap: "8px",
                                padding: "4px 8px",
                                borderRadius: "6px",
                                backgroundColor: rowBg,
                                color: rowColor,
                                fontSize: "12px",
                              }}
                            >
                              <span>
                                <strong>Donne #{d.dealNumber}</strong>
                                {d.specialTag !== null && ` · ${d.specialTag}`}
                                {isFlagged && " · SIGNALÉE"}
                              </span>
                              <strong>
                                {g.teamA[0]}/{g.teamA[1]} : +{d.pointsTeamA} |{" "}
                                {g.teamB[0]}/{g.teamB[1]} : +{d.pointsTeamB}
                              </strong>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* EDITEUR ADMIN : AJOUTER / ENLEVER DES POINTS MEME MATCH TERMINE */}
                    {isEditingThis && (
                      <div
                        style={{
                          padding: "10px",
                          borderRadius: "8px",
                          background: "var(--bg-card)",
                          border: "1.5px solid #E8A628",
                          display: "flex",
                          flexDirection: "column",
                          gap: "10px",
                        }}
                      >
                        <strong style={{ fontSize: "12.5px" }}>
                          Modifier les points du match (recalcul Elo automatique)
                        </strong>

                        <div
                          style={{
                            display: "grid",
                            gridTemplateColumns: "1fr 1fr",
                            gap: "10px",
                          }}
                        >
                          <div style={{ display: "flex", flexDirection: "column", gap: "5px" }}>
                            <label className="field-label">
                              {g.teamA[0]} &amp; {g.teamA[1]}
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={20000}
                              className="field-input tabular-nums"
                              value={editScoreA}
                              onChange={(e) =>
                                setEditScoreA(
                                  Math.max(0, Number.parseInt(e.target.value, 10) || 0),
                                )
                              }
                            />
                            <div style={{ display: "flex", gap: "4px", flexWrap: "wrap" }}>
                              {[-160, -100, -20, 20, 100, 160].map((delta) => {
                                let label = String(delta);
                                if (delta > 0) {
                                  label = `+${delta}`;
                                }
                                return (
                                  <button
                                    key={`a-${delta}`}
                                    type="button"
                                    className="btn btn-sm btn-secondary"
                                    style={{ minHeight: "26px", padding: "0 7px", fontSize: "11px" }}
                                    onClick={() =>
                                      setEditScoreA((prev) => Math.max(0, prev + delta))
                                    }
                                  >
                                    {label}
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          <div style={{ display: "flex", flexDirection: "column", gap: "5px" }}>
                            <label className="field-label">
                              {g.teamB[0]} &amp; {g.teamB[1]}
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={20000}
                              className="field-input tabular-nums"
                              value={editScoreB}
                              onChange={(e) =>
                                setEditScoreB(
                                  Math.max(0, Number.parseInt(e.target.value, 10) || 0),
                                )
                              }
                            />
                            <div style={{ display: "flex", gap: "4px", flexWrap: "wrap" }}>
                              {[-160, -100, -20, 20, 100, 160].map((delta) => {
                                let label = String(delta);
                                if (delta > 0) {
                                  label = `+${delta}`;
                                }
                                return (
                                  <button
                                    key={`b-${delta}`}
                                    type="button"
                                    className="btn btn-sm btn-secondary"
                                    style={{ minHeight: "26px", padding: "0 7px", fontSize: "11px" }}
                                    onClick={() =>
                                      setEditScoreB((prev) => Math.max(0, prev + delta))
                                    }
                                  >
                                    {label}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        </div>

                        {editDeals.length > 0 && (
                          <div style={{ display: "flex", flexDirection: "column", gap: "5px" }}>
                            <span style={{ fontSize: "11.5px", fontWeight: 700, color: "var(--ink-muted)" }}>
                              Corriger ou retirer une donne précise (recalcule le total) :
                            </span>
                            {editDeals.map((d, dIdx) => (
                              <div
                                key={d.id}
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  gap: "6px",
                                  flexWrap: "wrap",
                                  fontSize: "12px",
                                }}
                              >
                                <strong style={{ minWidth: "66px" }}>
                                  Donne #{dIdx + 1}
                                </strong>
                                <input
                                  type="number"
                                  min={0}
                                  max={5000}
                                  className="field-input tabular-nums"
                                  style={{ width: "80px", minHeight: "30px" }}
                                  value={d.pointsTeamA}
                                  onChange={(e) => {
                                    const val = Math.max(
                                      0,
                                      Number.parseInt(e.target.value, 10) || 0,
                                    );
                                    const nextList = editDeals.map((item, i) => {
                                      if (i === dIdx) {
                                        return { ...item, pointsTeamA: val };
                                      }
                                      return item;
                                    });
                                    setEditDeals(nextList);
                                    setEditScoreA(
                                      nextList.reduce((acc, x) => acc + x.pointsTeamA, 0),
                                    );
                                    setEditScoreB(
                                      nextList.reduce((acc, x) => acc + x.pointsTeamB, 0),
                                    );
                                  }}
                                />
                                <span>–</span>
                                <input
                                  type="number"
                                  min={0}
                                  max={5000}
                                  className="field-input tabular-nums"
                                  style={{ width: "80px", minHeight: "30px" }}
                                  value={d.pointsTeamB}
                                  onChange={(e) => {
                                    const val = Math.max(
                                      0,
                                      Number.parseInt(e.target.value, 10) || 0,
                                    );
                                    const nextList = editDeals.map((item, i) => {
                                      if (i === dIdx) {
                                        return { ...item, pointsTeamB: val };
                                      }
                                      return item;
                                    });
                                    setEditDeals(nextList);
                                    setEditScoreA(
                                      nextList.reduce((acc, x) => acc + x.pointsTeamA, 0),
                                    );
                                    setEditScoreB(
                                      nextList.reduce((acc, x) => acc + x.pointsTeamB, 0),
                                    );
                                  }}
                                />
                                <button
                                  type="button"
                                  className="btn btn-sm btn-ghost-danger"
                                  style={{ minHeight: "28px", padding: "0 8px", fontSize: "11px" }}
                                  onClick={() => {
                                    const nextList = editDeals.filter((_, i) => i !== dIdx);
                                    setEditDeals(nextList);
                                    setEditScoreA(
                                      nextList.reduce((acc, x) => acc + x.pointsTeamA, 0),
                                    );
                                    setEditScoreB(
                                      nextList.reduce((acc, x) => acc + x.pointsTeamB, 0),
                                    );
                                  }}
                                >
                                  Suppr.
                                </button>
                              </div>
                            ))}
                          </div>
                        )}

                        {isDisputed && (
                          <label
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "6px",
                              fontSize: "12px",
                              cursor: "pointer",
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={editResolveDispute}
                              onChange={(e) => setEditResolveDispute(e.target.checked)}
                            />
                            <span>Marquer le signalement comme résolu</span>
                          </label>
                        )}

                        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                          <button
                            type="button"
                            className="btn btn-sm btn-primary"
                            onClick={() => {
                              void postManageAction({
                                action: "edit_casual_game_scores",
                                gameId: g.id,
                                scoreA: editScoreA,
                                scoreB: editScoreB,
                                deals: editDeals,
                                resolveDispute: editResolveDispute,
                              });
                              setEditingGameId(null);
                            }}
                          >
                            <CheckIcon size={14} />
                            <span>
                              Enregistrer ({editScoreA} – {editScoreB})
                            </span>
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-secondary"
                            onClick={() => setEditingGameId(null)}
                          >
                            Annuler
                          </button>
                        </div>
                      </div>
                    )}

                    {/* PANNEAU SANCTION CIBLEE (N'IMPORTE QUEL JOUEUR OU LE SIGNALEUR) */}
                    {isSanctioningThis && (
                      <div
                        style={{
                          padding: "10px",
                          borderRadius: "8px",
                          background: "var(--bg-card)",
                          border: "1.5px solid #C8342B",
                          display: "flex",
                          flexDirection: "column",
                          gap: "8px",
                        }}
                      >
                        <strong style={{ fontSize: "12.5px", color: "#C8342B" }}>
                          Sanctionner un joueur du match OU le signaleur
                        </strong>

                        <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                          {targetCandidates.map((cand) => {
                            let btnClass = "btn btn-sm btn-secondary";
                            if (sanctionTarget === cand.value) {
                              btnClass = "btn btn-sm btn-primary";
                            }
                            return (
                              <button
                                key={`${cand.role}-${cand.value}`}
                                type="button"
                                className={btnClass}
                                onClick={() => {
                                  setSanctionTarget(cand.value);
                                  if (cand.role === "Signaleur") {
                                    setSanctionKind("false_report_warning");
                                  } else {
                                    setSanctionKind("penalty_notice");
                                  }
                                }}
                              >
                                {cand.label} ({cand.role})
                              </button>
                            );
                          })}
                        </div>

                        <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", alignItems: "center" }}>
                          <span style={{ fontSize: "11.5px", fontWeight: 700, color: "var(--ink-muted)" }}>
                            Malus Elo :
                          </span>
                          {["0", "-25", "-50", "-100", "-200"].map((pts) => {
                            let borderCol = "var(--border-subtle)";
                            if (sanctionPenalty === pts) {
                              borderCol = "#C8342B";
                            }
                            return (
                              <button
                                key={pts}
                                type="button"
                                className="btn btn-sm btn-secondary"
                                style={{ borderColor: borderCol, minHeight: "28px" }}
                                onClick={() => setSanctionPenalty(pts)}
                              >
                                {pts === "0" && "0 (Avertissement)"}
                                {pts !== "0" && `${pts} Elo`}
                              </button>
                            );
                          })}
                          <input
                            type="number"
                            className="field-input tabular-nums"
                            style={{ width: "86px", minHeight: "30px" }}
                            value={sanctionPenalty}
                            onChange={(e) => setSanctionPenalty(e.target.value)}
                          />
                        </div>

                        {(() => {
                          let penBorder = "var(--border-subtle)";
                          if (sanctionKind === "penalty_notice") {
                            penBorder = "#C8342B";
                          }
                          let falseBorder = "var(--border-subtle)";
                          if (sanctionKind === "false_report_warning") {
                            falseBorder = "#C8342B";
                          }
                          let warnBorder = "var(--border-subtle)";
                          if (sanctionKind === "cheat_warning") {
                            warnBorder = "#C8342B";
                          }
                          return (
                            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                              <button
                                type="button"
                                className="btn btn-sm btn-secondary"
                                style={{ borderColor: penBorder }}
                                onClick={() => setSanctionKind("penalty_notice")}
                              >
                                Triche / Sanction
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm btn-secondary"
                                style={{ borderColor: falseBorder }}
                                onClick={() => setSanctionKind("false_report_warning")}
                              >
                                Faux signalement
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm btn-secondary"
                                style={{ borderColor: warnBorder }}
                                onClick={() => setSanctionKind("cheat_warning")}
                              >
                                Avertissement simple
                              </button>
                            </div>
                          );
                        })()}

                        <input
                          type="text"
                          className="field-input"
                          placeholder="Motif / précision envoyée dans le pop-up au joueur (optionnel)..."
                          value={sanctionNote}
                          onChange={(e) => setSanctionNote(e.target.value)}
                        />

                        {isDisputed && (
                          <label
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "6px",
                              fontSize: "12px",
                              cursor: "pointer",
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={sanctionResolveDispute}
                              onChange={(e) => setSanctionResolveDispute(e.target.checked)}
                            />
                            <span>Clore le signalement en même temps</span>
                          </label>
                        )}

                        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                          <button
                            type="button"
                            className="btn btn-sm btn-primary"
                            onClick={() => {
                              const parsedPen = Number.parseInt(sanctionPenalty, 10) || 0;
                              let resolveId: string | undefined = undefined;
                              if (isDisputed && sanctionResolveDispute) {
                                resolveId = g.id;
                              }
                              void postManageAction({
                                action: "send_player_warning",
                                targetName: sanctionTarget || g.teamA[0],
                                kind: sanctionKind,
                                penaltyPoints: parsedPen,
                                customNote: sanctionNote.trim() || undefined,
                                resolveGameId: resolveId,
                              });
                              setSanctionGameId(null);
                            }}
                          >
                            Appliquer la sanction à {sanctionTarget || g.teamA[0]}
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-secondary"
                            onClick={() => setSanctionGameId(null)}
                          >
                            Fermer
                          </button>
                        </div>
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
