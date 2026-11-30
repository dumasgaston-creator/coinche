"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  playBuiltinSoundPreset,
  playMatchOutcomeSound,
} from "@/components/live/sound-engine";
import { useClubAccount } from "@/lib/auth/use-club-account";
import {
  addDealToCasualGameInStore,
  collectKnownSchoolPlayers,
  finishCasualGameInStore,
  getCasualGamesForPlayer,
  registerOrUpdateDirectoryPlayer,
  reportCasualGameDisputeInStore,
  startCasualGame,
  undoLastDealInCasualGameStore,
  type CasualGameRecord,
  type CasualSpecialTag,
} from "@/lib/casual/casual-store";
import { useCasualGamesStore } from "@/lib/casual/use-casual-store";
import { normalizeComparisonKey } from "@/lib/security/sanitize";
import { useTournamentStore } from "@/lib/tournament/use-tournament-store";
import {
  AlertTriangleIcon,
  CheckIcon,
  TableCardsIcon,
  TrophyIcon,
} from "@/components/icons/Icons";

const QUICK_DEAL_PTS: readonly number[] = [80, 90, 100, 110, 120, 160, 250, 320];

const TARGET_OPTIONS: ReadonlyArray<{ label: string; value: number | null }> = [
  { label: "500", value: 500 },
  { label: "1000", value: 1000 },
  { label: "1500", value: 1500 },
  { label: "Libre", value: null },
];

const SPECIAL_TAGS: ReadonlyArray<{
  id: Exclude<CasualSpecialTag, null>;
  label: string;
}> = [
  { id: "capot", label: "Capot" },
  { id: "generale", label: "Générale" },
  { id: "coinche", label: "Coinche" },
  { id: "surcoinche", label: "Surcoinche" },
];

const DISPUTE_REASONS: readonly string[] = [
  "Je n'ai pas joué cette partie",
  "Score faux / J'ai perdu des points injustement",
  "Alliance ou triche entre joueurs",
];

const SEEN_GAMES_STORAGE_KEY = "coincheirb-seen-bar-games-v1";

function formatDateShort(iso: string): string {
  try {
    const d = new Date(iso);
    const day = String(d.getDate()).padStart(2, "0");
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    return `${day}/${month} · ${hh}h${mm}`;
  } catch {
    return "Aujourd'hui";
  }
}

function readSeenGameIds(): string[] {
  if (typeof window === "undefined") {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(SEEN_GAMES_STORAGE_KEY);
    if (raw !== null && raw.length > 0) {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter((x): x is string => typeof x === "string");
      }
    }
  } catch {
    // Ignore
  }
  return [];
}

function saveSeenGameIds(ids: string[]): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.setItem(
      SEEN_GAMES_STORAGE_KEY,
      JSON.stringify(ids.slice(-300)),
    );
  } catch {
    // Ignore
  }
}

export function PartieLibreView() {
  const { state: tournamentState } = useTournamentStore();
  const { games, directory } = useCasualGamesStore();
  const { account } = useClubAccount();

  const [activeTab, setActiveTab] = useState<"play" | "history">("play");

  const [playerA1, setPlayerA1] = useState<string>("");
  const [playerA2, setPlayerA2] = useState<string>("");
  const [playerB1, setPlayerB1] = useState<string>("");
  const [playerB2, setPlayerB2] = useState<string>("");
  const [targetScore, setTargetScore] = useState<number | null>(1000);
  const [setupError, setSetupError] = useState<string | null>(null);

  const [activeGameId, setActiveGameId] = useState<string | null>(null);
  const [ptsA, setPtsA] = useState<string>("");
  const [ptsB, setPtsB] = useState<string>("");
  const [quickSide, setQuickSide] = useState<"a" | "b">("a");
  const [specialTag, setSpecialTag] = useState<CasualSpecialTag>(null);
  const [dealError, setDealError] = useState<string | null>(null);

  const [historySearch, setHistorySearch] = useState<string>("");
  const [seenGameIds, setSeenGameIds] = useState<string[]>([]);
  const [reportingGameId, setReportingGameId] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState<string>(
    DISPUTE_REASONS[0] ?? "Score faux / J'ai perdu des points injustement",
  );
  const [reportCustomNote, setReportCustomNote] = useState<string>("");
  const [reportFeedback, setReportFeedback] = useState<string | null>(null);

  useEffect(() => {
    setSeenGameIds(readSeenGameIds());
  }, []);

  useEffect(() => {
    if (account !== null && playerA1.trim().length === 0) {
      setPlayerA1(account.firstName);
    }
    if (typeof window !== "undefined") {
      try {
        const params = new URLSearchParams(window.location.search);
        const pInvite = params.get("partenaire");
        if (pInvite !== null && pInvite.trim().length > 0 && playerA2 === "") {
          setPlayerA2(pInvite.trim());
        }
      } catch {
        // Ignore
      }
    }
  }, [account, playerA1, playerA2]);

  const knownPlayers = useMemo(
    () => collectKnownSchoolPlayers(tournamentState, games, directory),
    [tournamentState, games, directory],
  );

  const inProgressGames = useMemo(
    () => games.filter((g) => g.status === "in_progress"),
    [games],
  );

  let activeGame: CasualGameRecord | null = null;
  if (activeGameId !== null) {
    activeGame = games.find((g) => g.id === activeGameId) ?? null;
  }
  if (activeGame === null && inProgressGames[0] !== undefined) {
    activeGame = inProgressGames[0];
  }

  // Identification du joueur courant pour detecter les parties ou quelqu'un l'a ajoute
  const myIdentityKeys = useMemo(() => {
    const keys = new Set<string>();
    if (account !== null) {
      const k1 = normalizeComparisonKey(account.pseudo);
      const k2 = normalizeComparisonKey(account.firstName);
      if (k1.length > 0) {
        keys.add(k1);
      }
      if (k2.length > 0) {
        keys.add(k2);
      }
    }
    const typedKey = normalizeComparisonKey(playerA1);
    if (typedKey.length >= 2) {
      keys.add(typedKey);
    }
    return keys;
  }, [account, playerA1]);

  function isUserInGame(game: CasualGameRecord): boolean {
    if (myIdentityKeys.size === 0) {
      return false;
    }
    const gPlayers = [
      normalizeComparisonKey(game.teamA[0]),
      normalizeComparisonKey(game.teamA[1]),
      normalizeComparisonKey(game.teamB[0]),
      normalizeComparisonKey(game.teamB[1]),
    ];
    for (const gp of gPlayers) {
      if (myIdentityKeys.has(gp)) {
        return true;
      }
    }
    return false;
  }

  function wasAddedBySomeoneElse(game: CasualGameRecord): boolean {
    if (!isUserInGame(game)) {
      return false;
    }
    const creatorKey = normalizeComparisonKey(game.createdByPseudo ?? "");
    if (creatorKey.length > 0 && myIdentityKeys.has(creatorKey)) {
      return false;
    }
    return true;
  }

  const unseenAddedGames = useMemo(() => {
    const seenSet = new Set(seenGameIds);
    return games.filter(
      (g) => !seenSet.has(g.id) && wasAddedBySomeoneElse(g),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [games, seenGameIds, myIdentityKeys]);

  const filteredHistory = useMemo(
    () => getCasualGamesForPlayer(games, historySearch),
    [games, historySearch],
  );

  function markAllAddedGamesSeen() {
    const nextSet = new Set(seenGameIds);
    for (const g of unseenAddedGames) {
      nextSet.add(g.id);
    }
    const arr = Array.from(nextSet);
    setSeenGameIds(arr);
    saveSeenGameIds(arr);
  }

  function handleStartGame(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSetupError(null);
    try {
      let creatorLabel = playerA1.trim();
      if (account !== null) {
        creatorLabel = account.pseudo;
      }

      const created = startCasualGame({
        playerA1,
        playerA2,
        playerB1,
        playerB2,
        targetScore,
        locationLabel: "Au BAR",
        createdByPseudo: creatorLabel,
      });

      // Enregistre automatiquement les 4 joueurs dans l'annuaire sans bloquer ni demander avant
      const allFour = [playerA1, playerA2, playerB1, playerB2];
      for (const pName of allFour) {
        if (pName.trim().length >= 2) {
          try {
            registerOrUpdateDirectoryPlayer({
              name: pName.trim(),
              addedByPseudo: creatorLabel,
            });
          } catch {
            // Ignore
          }
        }
      }

      const nextSeen = Array.from(new Set([...seenGameIds, created.id]));
      setSeenGameIds(nextSeen);
      saveSeenGameIds(nextSeen);

      setActiveGameId(created.id);
      setPlayerA2("");
      setPlayerB1("");
      setPlayerB2("");
      playBuiltinSoundPreset("hog_rider");
    } catch (err) {
      let msg = "Vérifiez les 4 prénoms de joueurs.";
      if (err instanceof Error) {
        msg = err.message;
      }
      setSetupError(msg);
    }
  }

  function handleAddDeal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (activeGame === null) {
      return;
    }
    setDealError(null);

    const parsedA = Number.parseInt(ptsA.trim() || "0", 10);
    const parsedB = Number.parseInt(ptsB.trim() || "0", 10);
    if (
      Number.isNaN(parsedA) ||
      Number.isNaN(parsedB) ||
      parsedA < 0 ||
      parsedB < 0
    ) {
      setDealError("Points invalides.");
      return;
    }
    if (parsedA === 0 && parsedB === 0) {
      setDealError("Ajoutez les points d'au moins une équipe.");
      return;
    }

    const updatedGames = addDealToCasualGameInStore({
      gameId: activeGame.id,
      pointsTeamA: parsedA,
      pointsTeamB: parsedB,
      specialTag,
    });

    const refreshed = updatedGames.find((g) => g.id === activeGame?.id);
    if (refreshed !== undefined && refreshed.status === "completed") {
      if (refreshed.winnerSide === "team_a") {
        playMatchOutcomeSound("win");
      } else {
        playMatchOutcomeSound("lose");
      }
    }

    setPtsA("");
    setPtsB("");
    setSpecialTag(null);
  }

  function handleQuickChip(val: number) {
    if (quickSide === "a") {
      setPtsA(String(val));
      if (ptsB === "") {
        setPtsB("0");
      }
    } else {
      setPtsB(String(val));
      if (ptsA === "") {
        setPtsA("0");
      }
    }
  }

  function handleSubmitDisputeReport(gameId: string) {
    let reporter = playerA1.trim() || "Joueur";
    if (account !== null) {
      reporter = `${account.firstName} (@${account.pseudo})`;
    }
    let fullReason = reportReason;
    if (reportCustomNote.trim().length > 0) {
      fullReason = `${reportReason} — ${reportCustomNote.trim()}`;
    }
    reportCasualGameDisputeInStore({
      gameId,
      reportedBy: reporter,
      reason: fullReason,
    });
    setReportingGameId(null);
    setReportCustomNote("");
    setReportFeedback(
      "Signalement envoyé à l'Admin ! La partie est marquée pour vérification et remboursement de points.",
    );
  }

  let activeTargetLabel = "Score libre";
  if (activeGame !== null && activeGame.targetScore !== null) {
    activeTargetLabel = `Objectif ${activeGame.targetScore} pts`;
  }

  const seenSet = new Set(seenGameIds);

  return (
    <div className="jouer-shell">
      <datalist id="enseirb-players-list">
        {knownPlayers.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>

      {/* EN-TETE EPURE + NAVIGATION 2 ONGLETS AVEC PASTILLE NOTIFICATION */}
      <header className="jouer-topbar">
        <div>
          <span className="eyebrow">Au BAR · Saison 2026-2027</span>
          <h1 className="jouer-title">Partie Libre</h1>
        </div>

        <div className="jouer-tabs-bar" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "play"}
            className="jouer-tab-btn"
            data-active={String(activeTab === "play")}
            onClick={() => setActiveTab("play")}
          >
            <TableCardsIcon size={15} />
            <span>Table</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "history"}
            className="jouer-tab-btn"
            data-active={String(activeTab === "history")}
            onClick={() => {
              setActiveTab("history");
            }}
          >
            <span>Parties jouées ({games.length})</span>
            {unseenAddedGames.length > 0 && (
              <span
                className="jouer-notif-dot"
                title={`${unseenAddedGames.length} nouvelle(s) partie(s) où tu as été ajouté`}
              >
                {unseenAddedGames.length}
              </span>
            )}
          </button>
        </div>
      </header>

      {/* ALERTE PASTILLE SI QUELQU'UN T'A AJOUTE DANS UNE PARTIE */}
      {unseenAddedGames.length > 0 && activeTab === "play" && (
        <button
          type="button"
          onClick={() => setActiveTab("history")}
          style={{
            width: "100%",
            padding: "12px 16px",
            borderRadius: "16px",
            border: "1.5px solid #e8a628",
            backgroundColor: "rgba(232, 166, 40, 0.12)",
            color: "var(--ink-primary)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "10px",
            cursor: "pointer",
            textAlign: "left",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <span className="jouer-notif-dot">{unseenAddedGames.length}</span>
            <span style={{ fontSize: "13.5px", fontWeight: 700 }}>
              Tu as été ajouté dans {unseenAddedGames.length} partie(s) · Voir ou
              signaler un score
            </span>
          </div>
          <span style={{ fontSize: "12px", fontWeight: 800, color: "#a64622" }}>
            Voir →
          </span>
        </button>
      )}

      {/* ====================================================================
          ONGLET 1 : TABLE & CREATION FLUIDE
         ==================================================================== */}
      {activeTab === "play" && (
        <>
          {/* PARTIE EN COURS */}
          {activeGame !== null && (
            <section className="jouer-live-board" aria-label="Partie en cours">
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "8px",
                  fontSize: "12px",
                  color: "#d5c7b8",
                }}
              >
                <span>
                  {activeGame.locationLabel} · {activeTargetLabel}
                </span>
                <span className="tabular-nums">
                  {activeGame.deals.length} donne(s)
                </span>
              </div>

              <div className="jouer-live-scores">
                <div
                  className="jouer-live-team"
                  data-leading={String(activeGame.scoreA > activeGame.scoreB)}
                >
                  <span className="jouer-live-names">
                    {activeGame.teamA[0]} &amp; {activeGame.teamA[1]}
                  </span>
                  <span className="jouer-live-pts">{activeGame.scoreA}</span>
                </div>

                <div
                  className="jouer-live-team"
                  data-leading={String(activeGame.scoreB > activeGame.scoreA)}
                >
                  <span className="jouer-live-names">
                    {activeGame.teamB[0]} &amp; {activeGame.teamB[1]}
                  </span>
                  <span className="jouer-live-pts">{activeGame.scoreB}</span>
                </div>
              </div>

              {activeGame.status === "in_progress" && (
                <form
                  onSubmit={handleAddDeal}
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: "12px",
                  }}
                  noValidate
                >
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "1fr 1fr",
                      gap: "10px",
                    }}
                  >
                    <input
                      type="text"
                      inputMode="numeric"
                      className="jouer-input-soft tabular-nums"
                      style={{
                        textAlign: "center",
                        fontSize: "20px",
                        fontWeight: 800,
                      }}
                      placeholder={`Pts ${activeGame.teamA[0]}`}
                      value={ptsA}
                      onFocus={() => setQuickSide("a")}
                      onChange={(e) => setPtsA(e.target.value)}
                    />
                    <input
                      type="text"
                      inputMode="numeric"
                      className="jouer-input-soft tabular-nums"
                      style={{
                        textAlign: "center",
                        fontSize: "20px",
                        fontWeight: 800,
                      }}
                      placeholder={`Pts ${activeGame.teamB[0]}`}
                      value={ptsB}
                      onFocus={() => setQuickSide("b")}
                      onChange={(e) => setPtsB(e.target.value)}
                    />
                  </div>

                  <div className="quick-chips">
                    {QUICK_DEAL_PTS.map((val) => (
                      <button
                        key={val}
                        type="button"
                        className="chip-btn"
                        style={{ borderRadius: "10px" }}
                        onClick={() => handleQuickChip(val)}
                      >
                        +{val}
                      </button>
                    ))}
                  </div>

                  <div className="jouer-tag-pills">
                    {SPECIAL_TAGS.map((tag) => {
                      const isActive = specialTag === tag.id;
                      return (
                        <button
                          key={tag.id}
                          type="button"
                          className="jouer-tag-pill"
                          data-active={String(isActive)}
                          onClick={() => {
                            if (isActive) {
                              setSpecialTag(null);
                            } else {
                              setSpecialTag(tag.id);
                            }
                          }}
                        >
                          {tag.label}
                        </button>
                      );
                    })}
                  </div>

                  {dealError !== null && (
                    <div className="banner banner-fail">{dealError}</div>
                  )}

                  <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                    <button
                      type="submit"
                      className="btn btn-primary"
                      style={{ flex: 1, borderRadius: "12px" }}
                    >
                      <CheckIcon size={16} />
                      <span>Ajouter la donne</span>
                    </button>

                    {activeGame.deals.length > 0 && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        style={{ borderRadius: "12px" }}
                        onClick={() => {
                          if (activeGame !== null) {
                            undoLastDealInCasualGameStore(activeGame.id);
                          }
                        }}
                      >
                        Annuler
                      </button>
                    )}

                    {activeGame.scoreA !== activeGame.scoreB && (
                      <button
                        type="button"
                        className="btn btn-pass btn-sm"
                        style={{ borderRadius: "12px" }}
                        onClick={() => {
                          if (activeGame !== null) {
                            const wonA = activeGame.scoreA > activeGame.scoreB;
                            finishCasualGameInStore({ gameId: activeGame.id });
                            if (wonA) {
                              playMatchOutcomeSound("win");
                            } else {
                              playMatchOutcomeSound("lose");
                            }
                          }
                        }}
                      >
                        Terminer
                      </button>
                    )}
                  </div>
                </form>
              )}

              {activeGame.status === "completed" && (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "10px",
                    flexWrap: "wrap",
                    paddingTop: "6px",
                    borderTop: "1px solid rgba(255, 253, 248, 0.12)",
                  }}
                >
                  <span
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "6px",
                      fontSize: "13px",
                      fontWeight: 700,
                      color: "#e8a628",
                    }}
                  >
                    <TrophyIcon size={15} />
                    <span>Partie enregistrée au classement</span>
                  </span>

                  <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      style={{ borderRadius: "10px" }}
                      onClick={() => {
                        let creatorLabel = activeGame.teamA[0];
                        if (account !== null) {
                          creatorLabel = account.pseudo;
                        }
                        const created = startCasualGame({
                          playerA1: activeGame.teamA[0],
                          playerA2: activeGame.teamA[1],
                          playerB1: activeGame.teamB[0],
                          playerB2: activeGame.teamB[1],
                          targetScore: activeGame.targetScore,
                          locationLabel: "Au BAR",
                          createdByPseudo: creatorLabel,
                        });
                        setActiveGameId(created.id);
                      }}
                    >
                      Revanche
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-secondary"
                      style={{ borderRadius: "10px" }}
                      onClick={() => setActiveGameId(null)}
                    >
                      Nouvelle table
                    </button>
                  </div>
                </div>
              )}
            </section>
          )}

          {/* CREATION FLUIDE D'UNE NOUVELLE PARTIE */}
          <section className="jouer-fluid-card" aria-labelledby="new-game-title">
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
                <h2
                  id="new-game-title"
                  className="font-display"
                  style={{
                    margin: 0,
                    fontSize: "22px",
                    fontWeight: 800,
                    textTransform: "uppercase",
                  }}
                >
                  Lancer une table
                </h2>
                <p
                  style={{
                    margin: "2px 0 0",
                    fontSize: "12.5px",
                    color: "var(--ink-muted)",
                  }}
                >
                  Ajoute librement qui tu veux à ta table. Les joueurs recevront
                  une notification dans leurs parties jouées.
                </p>
              </div>

              <div className="jouer-target-row">
                {TARGET_OPTIONS.map((opt) => (
                  <button
                    key={opt.label}
                    type="button"
                    className="jouer-target-btn"
                    data-active={String(targetScore === opt.value)}
                    onClick={() => setTargetScore(opt.value)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <form
              onSubmit={handleStartGame}
              style={{ display: "flex", flexDirection: "column", gap: "14px" }}
              noValidate
            >
              <div className="jouer-teams-grid">
                <div className="jouer-side-card" data-side="a">
                  <span
                    style={{
                      fontSize: "11.5px",
                      fontWeight: 800,
                      letterSpacing: "0.05em",
                      textTransform: "uppercase",
                      color: "#a64622",
                    }}
                  >
                    Ton duo
                  </span>
                  <input
                    type="text"
                    list="enseirb-players-list"
                    className="jouer-input-soft"
                    placeholder="Ton prénom"
                    value={playerA1}
                    onChange={(e) => setPlayerA1(e.target.value)}
                  />
                  <input
                    type="text"
                    list="enseirb-players-list"
                    className="jouer-input-soft"
                    placeholder="Prénom de ton partenaire"
                    value={playerA2}
                    onChange={(e) => setPlayerA2(e.target.value)}
                  />
                </div>

                <div className="jouer-side-card" data-side="b">
                  <span
                    style={{
                      fontSize: "11.5px",
                      fontWeight: 800,
                      letterSpacing: "0.05em",
                      textTransform: "uppercase",
                      color: "var(--ink-muted)",
                    }}
                  >
                    Adversaires
                  </span>
                  <input
                    type="text"
                    list="enseirb-players-list"
                    className="jouer-input-soft"
                    placeholder="Adversaire 1"
                    value={playerB1}
                    onChange={(e) => setPlayerB1(e.target.value)}
                  />
                  <input
                    type="text"
                    list="enseirb-players-list"
                    className="jouer-input-soft"
                    placeholder="Adversaire 2"
                    value={playerB2}
                    onChange={(e) => setPlayerB2(e.target.value)}
                  />
                </div>
              </div>

              {setupError !== null && (
                <div className="banner banner-fail">{setupError}</div>
              )}

              <button
                type="submit"
                className="btn btn-primary btn-full"
                style={{ borderRadius: "14px", minHeight: "48px" }}
              >
                <TableCardsIcon size={17} />
                <span>Démarrer la partie</span>
              </button>
            </form>
          </section>
        </>
      )}

      {/* ====================================================================
          ONGLET 2 : PARTIES JOUEES, NOTIFICATIONS & SIGNALEMENT ANTI-TRICHE
         ==================================================================== */}
      {activeTab === "history" && (
        <section className="jouer-fluid-card" aria-label="Parties jouées">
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
              <h2
                className="font-display"
                style={{
                  margin: 0,
                  fontSize: "22px",
                  fontWeight: 800,
                  textTransform: "uppercase",
                }}
              >
                Parties jouées ({filteredHistory.length})
              </h2>
              <p
                style={{
                  margin: "2px 0 0",
                  fontSize: "12px",
                  color: "var(--ink-muted)",
                }}
              >
                Une erreur ou une triche sur une partie où tu as perdu des
                points ? Clique sur « Signaler » pour prévenir l&apos;Admin.
              </p>
            </div>

            <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
              {unseenAddedGames.length > 0 && (
                <button
                  type="button"
                  className="btn btn-sm btn-secondary"
                  style={{ borderRadius: "10px" }}
                  onClick={markAllAddedGamesSeen}
                >
                  Tout marquer comme vu ({unseenAddedGames.length})
                </button>
              )}
              <input
                type="search"
                className="jouer-input-soft"
                style={{ maxWidth: "200px", minHeight: "36px", fontSize: "13px" }}
                placeholder="Filtrer par prénom..."
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
              />
            </div>
          </div>

          {reportFeedback !== null && (
            <div className="banner banner-pass" role="status">
              <CheckIcon size={15} />
              <span>{reportFeedback}</span>
            </div>
          )}

          {filteredHistory.length === 0 && (
            <p
              style={{
                margin: 0,
                fontSize: "13.5px",
                color: "var(--ink-secondary)",
              }}
            >
              Aucune partie enregistrée pour le moment.
            </p>
          )}

          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            {filteredHistory.map((g) => {
              const winA = g.winnerSide === "team_a";
              const winB = g.winnerSide === "team_b";
              const isUnseenForMe =
                !seenSet.has(g.id) && wasAddedBySomeoneElse(g);
              const isDisputed = g.disputeStatus === "open";
              const isReportingThis = reportingGameId === g.id;

              return (
                <article
                  key={g.id}
                  className="jouer-history-card"
                  data-unseen={String(isUnseenForMe)}
                  data-disputed={String(isDisputed)}
                >
                  <div className="jouer-history-top">
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "6px",
                        flexWrap: "wrap",
                      }}
                    >
                      <span>{formatDateShort(g.createdAt)}</span>
                      {g.createdByPseudo !== undefined &&
                        g.createdByPseudo !== null && (
                          <span>· créée par {g.createdByPseudo}</span>
                        )}
                      {isUnseenForMe && (
                        <span
                          style={{
                            padding: "2px 8px",
                            borderRadius: "999px",
                            backgroundColor: "#e8a628",
                            color: "#161210",
                            fontSize: "10.5px",
                            fontWeight: 800,
                            textTransform: "uppercase",
                          }}
                        >
                          Nouveau · Tu as été ajouté
                        </span>
                      )}
                      {isDisputed && (
                        <span
                          style={{
                            padding: "2px 8px",
                            borderRadius: "999px",
                            backgroundColor: "rgba(200, 52, 43, 0.14)",
                            color: "#c8342b",
                            fontSize: "10.5px",
                            fontWeight: 800,
                            textTransform: "uppercase",
                          }}
                        >
                          Signalée à l&apos;Admin ({g.disputeBy ?? "Joueur"})
                        </span>
                      )}
                    </div>

                    <div style={{ display: "inline-flex", gap: "6px", flexWrap: "wrap" }}>
                      {isUnseenForMe && (
                        <button
                          type="button"
                          className="btn btn-sm btn-secondary"
                          style={{
                            minHeight: "28px",
                            padding: "0 10px",
                            borderRadius: "999px",
                            fontSize: "11.5px",
                          }}
                          onClick={() => {
                            const next = Array.from(
                              new Set([...seenGameIds, g.id]),
                            );
                            setSeenGameIds(next);
                            saveSeenGameIds(next);
                          }}
                        >
                          OK, vu
                        </button>
                      )}

                      {g.status === "in_progress" && (
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          style={{
                            minHeight: "28px",
                            padding: "0 10px",
                            borderRadius: "999px",
                            fontSize: "11.5px",
                          }}
                          onClick={() => {
                            setActiveGameId(g.id);
                            setActiveTab("play");
                          }}
                        >
                          Reprendre
                        </button>
                      )}

                      <button
                        type="button"
                        className="btn btn-sm btn-ghost-danger"
                        style={{
                          minHeight: "28px",
                          padding: "0 10px",
                          borderRadius: "999px",
                          fontSize: "11.5px",
                        }}
                        onClick={() => {
                          if (isReportingThis) {
                            setReportingGameId(null);
                          } else {
                            setReportingGameId(g.id);
                          }
                        }}
                      >
                        <AlertTriangleIcon size={12} />
                        <span>Signaler triche / points perdus</span>
                      </button>
                    </div>
                  </div>

                  <div className="jouer-history-match">
                    <span
                      className="jouer-history-side"
                      data-winner={String(winA)}
                    >
                      {g.teamA[0]} / {g.teamA[1]}
                    </span>
                    <span className="jouer-history-score">
                      {g.scoreA} – {g.scoreB}
                    </span>
                    <span
                      className="jouer-history-side"
                      data-winner={String(winB)}
                      style={{ textAlign: "right" }}
                    >
                      {g.teamB[0]} / {g.teamB[1]}
                    </span>
                  </div>

                  {isDisputed && g.disputeReason !== null && (
                    <div
                      style={{
                        fontSize: "12px",
                        color: "#c8342b",
                        fontWeight: 600,
                      }}
                    >
                      Motif du signalement : « {g.disputeReason} »
                    </div>
                  )}

                  {isReportingThis && (
                    <div
                      style={{
                        marginTop: "4px",
                        padding: "12px",
                        borderRadius: "12px",
                        backgroundColor: "var(--bg-surface)",
                        border: "1px solid rgba(200, 52, 43, 0.35)",
                        display: "flex",
                        flexDirection: "column",
                        gap: "8px",
                      }}
                    >
                      <strong style={{ fontSize: "12.5px", color: "#c8342b" }}>
                        Signaler cette partie à l&apos;Admin (annulation &amp;
                        récupération des points perdus)
                      </strong>

                      <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                        {DISPUTE_REASONS.map((r) => {
                          let chipBorder = "var(--border-subtle)";
                          if (reportReason === r) {
                            chipBorder = "#c8342b";
                          }
                          return (
                            <button
                              key={r}
                              type="button"
                              className="btn btn-sm btn-secondary"
                              style={{
                                borderRadius: "999px",
                                fontSize: "11.5px",
                                borderColor: chipBorder,
                              }}
                              onClick={() => setReportReason(r)}
                            >
                              {r}
                            </button>
                          );
                        })}
                      </div>

                      <input
                        type="text"
                        className="jouer-input-soft"
                        style={{ minHeight: "38px", fontSize: "13px" }}
                        placeholder="Précision optionnelle pour l'Admin (ex. je n'étais pas au BAR)..."
                        value={reportCustomNote}
                        onChange={(e) => setReportCustomNote(e.target.value)}
                      />

                      <div style={{ display: "flex", gap: "8px" }}>
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          style={{ borderRadius: "10px" }}
                          onClick={() => handleSubmitDisputeReport(g.id)}
                        >
                          Envoyer à l&apos;Admin
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-secondary"
                          style={{ borderRadius: "10px" }}
                          onClick={() => setReportingGameId(null)}
                        >
                          Annuler
                        </button>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
