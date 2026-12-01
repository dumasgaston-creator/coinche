"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  playBuiltinSoundPreset,
  playMatchOutcomeSound,
} from "@/components/live/sound-engine";
import {
  SiteFeedbackPopup,
  isFeedbackPopupPermanentlyDismissed,
} from "@/components/layout/SiteFeedbackPopup";
import { useClubAccount } from "@/lib/auth/use-club-account";
import {
  INITIAL_ELO_RATING,
  addDealToCasualGameInStore,
  collectKnownSchoolPlayers,
  computeCombinedAnnualLeaderboard,
  previewEloStakes,
  deleteCasualGameFromStore,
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
  LockIcon,
  TableCardsIcon,
  TrophyIcon,
  UsersIcon,
} from "@/components/icons/Icons";

const QUICK_DEAL_PTS: readonly number[] = [
  80, 90, 100, 110, 120, 130, 140, 160, 250, 320, 500,
];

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
const MY_ACTIVE_GAME_STORAGE_KEY = "coincheirb-my-active-bar-game-id";

type PlayerSlotId = "a1" | "a2" | "b1" | "b2";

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

function readStoredActiveGameId(): string | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    const val = window.localStorage.getItem(MY_ACTIVE_GAME_STORAGE_KEY);
    if (val !== null && val.trim().length > 0) {
      return val.trim();
    }
  } catch {
    // Ignore
  }
  return null;
}

function writeStoredActiveGameId(gameId: string | null): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    if (gameId === null || gameId.trim().length === 0) {
      window.localStorage.removeItem(MY_ACTIVE_GAME_STORAGE_KEY);
    } else {
      window.localStorage.setItem(MY_ACTIVE_GAME_STORAGE_KEY, gameId.trim());
    }
  } catch {
    // Ignore
  }
}

export function PartieLibreView() {
  const { state: tournamentState } = useTournamentStore();
  const { games, directory } = useCasualGamesStore();
  const { account, verifiedPseudos } = useClubAccount();

  const [activeTab, setActiveTab] = useState<"play" | "history">("play");

  const [playerA1, setPlayerA1] = useState<string>("");
  const [playerA2, setPlayerA2] = useState<string>("");
  const [playerB1, setPlayerB1] = useState<string>("");
  const [playerB2, setPlayerB2] = useState<string>("");
  const [focusedSlot, setFocusedSlot] = useState<PlayerSlotId | null>(null);
  const [targetScore, setTargetScore] = useState<number | null>(1000);
  const [setupError, setSetupError] = useState<string | null>(null);

  const [activeGameId, setActiveGameIdState] = useState<string | null>(null);
  const [scoringSide, setScoringSide] = useState<"a" | "b">("a");
  const [dealPointsInput, setDealPointsInput] = useState<string>("");
  const [specialTag, setSpecialTag] = useState<CasualSpecialTag>(null);
  const [dealError, setDealError] = useState<string | null>(null);
  const [dealConfirmedMsg, setDealConfirmedMsg] = useState<string | null>(null);

  const [historySearch, setHistorySearch] = useState<string>("");
  const [seenGameIds, setSeenGameIds] = useState<string[]>([]);
  const [reportingGameId, setReportingGameId] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState<string>(
    DISPUTE_REASONS[0] ?? "Score faux / J'ai perdu des points injustement",
  );
  const [reportCustomNote, setReportCustomNote] = useState<string>("");
  const [reportFeedback, setReportFeedback] = useState<string | null>(null);
  const [feedbackPopupOpen, setFeedbackPopupOpen] = useState<boolean>(false);
  const [feedbackShownInSession, setFeedbackShownInSession] =
    useState<boolean>(false);

  function maybeOpenFeedbackPopup() {
    if (feedbackShownInSession || isFeedbackPopupPermanentlyDismissed()) {
      return;
    }
    setFeedbackShownInSession(true);
    setFeedbackPopupOpen(true);
  }

  const eloByKey = useMemo(() => {
    const out = new Map<string, number>();
    const board = computeCombinedAnnualLeaderboard(
      games,
      tournamentState,
      directory,
    );
    for (const p of board) {
      out.set(p.playerKey, p.annualPoints);
    }
    return out;
  }, [games, tournamentState, directory]);

  function setActiveGameId(nextId: string | null) {
    setActiveGameIdState(nextId);
    writeStoredActiveGameId(nextId);
  }

  useEffect(() => {
    setSeenGameIds(readSeenGameIds());
    const savedId = readStoredActiveGameId();
    if (savedId !== null) {
      setActiveGameIdState(savedId);
    }
  }, []);

  useEffect(() => {
    if (account !== null && playerA1.trim().length === 0) {
      setPlayerA1(account.pseudo);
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

  const verifiedKeySet = useMemo(() => {
    const s = new Set<string>();
    for (const vp of verifiedPseudos) {
      const k = normalizeComparisonKey(vp);
      if (k.length > 0) {
        s.add(k);
      }
    }
    if (account !== null) {
      s.add(normalizeComparisonKey(account.pseudo));
    }
    return s;
  }, [verifiedPseudos, account]);

  // Liste complete des joueurs connus + comptes connectes en base de donnees
  const allCandidatePlayers = useMemo(() => {
    const byKey = new Map<string, { name: string; isVerified: boolean }>();
    const addCandidate = (raw: string, forceVerified: boolean) => {
      const clean = raw.trim();
      const k = normalizeComparisonKey(clean);
      if (k.length < 2) {
        return;
      }
      const existing = byKey.get(k);
      const isVer = forceVerified || verifiedKeySet.has(k);
      if (existing === undefined) {
        byKey.set(k, { name: clean, isVerified: isVer });
      } else if (isVer && !existing.isVerified) {
        byKey.set(k, { name: clean, isVerified: true });
      }
    };

    for (const vp of verifiedPseudos) {
      addCandidate(vp, true);
    }
    if (account !== null) {
      addCandidate(account.pseudo, true);
    }
    const baseKnown = collectKnownSchoolPlayers(
      tournamentState,
      games,
      directory,
    );
    for (const name of baseKnown) {
      addCandidate(name, false);
    }

    return Array.from(byKey.values()).sort((a, b) => {
      if (a.isVerified !== b.isVerified) {
        if (a.isVerified) {
          return -1;
        }
        return 1;
      }
      return a.name.localeCompare(b.name, "fr");
    });
  }, [verifiedPseudos, account, tournamentState, games, directory, verifiedKeySet]);

  // Identification du joueur courant pour que sa table ne se melange JAMAIS avec celle d'un autre groupe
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

  // Uniquement les parties en cours auxquelles CE joueur participe
  const myInProgressGames = useMemo(
    () => games.filter((g) => g.status === "in_progress" && isUserInGame(g)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [games, myIdentityKeys],
  );

  // Resolution stricte de la partie active :
  // 1. La partie explicitement ouverte sur ce telephone (`activeGameId` dans localStorage)
  // 2. Sinon, uniquement une partie en cours ou le joueur connecte joue (`myInProgressGames[0]`)
  // -> Ne bascule JAMAIS sur la partie d'une autre table (ex. Odin/Chalet) !
  let activeGame: CasualGameRecord | null = null;
  if (activeGameId !== null) {
    activeGame = games.find((g) => g.id === activeGameId) ?? null;
  }
  if (activeGame === null && myInProgressGames[0] !== undefined) {
    activeGame = myInProgressGames[0];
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
    let sideABorder = "1px solid rgba(255, 253, 248, 0.18)";
  let sideABg = "rgba(255, 253, 248, 0.06)";
  let sideAColor = "#f7f2e8";
  if (scoringSide === "a") {
    sideABorder = "2px solid #e8a628";
    sideABg = "#e8a628";
    sideAColor = "#161210";
  }

  let sideBBorder = "1px solid rgba(255, 253, 248, 0.18)";
  let sideBBg = "rgba(255, 253, 248, 0.06)";
  let sideBColor = "#f7f2e8";
  if (scoringSide === "b") {
    sideBBorder = "2px solid #e8a628";
    sideBBg = "#e8a628";
    sideBColor = "#161210";
  }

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

  function getSuggestionsForSlot(
    slot: PlayerSlotId,
    currentVal: string,
  ): Array<{ name: string; isVerified: boolean }> {
    const usedKeys = new Set<string>();
    if (slot !== "a1" && playerA1.trim().length > 0) {
      usedKeys.add(normalizeComparisonKey(playerA1));
    }
    if (slot !== "a2" && playerA2.trim().length > 0) {
      usedKeys.add(normalizeComparisonKey(playerA2));
    }
    if (slot !== "b1" && playerB1.trim().length > 0) {
      usedKeys.add(normalizeComparisonKey(playerB1));
    }
    if (slot !== "b2" && playerB2.trim().length > 0) {
      usedKeys.add(normalizeComparisonKey(playerB2));
    }

    const q = normalizeComparisonKey(currentVal);
    return allCandidatePlayers
      .filter((cand) => {
        const ck = normalizeComparisonKey(cand.name);
        if (usedKeys.has(ck)) {
          return false;
        }
        if (q.length === 0) {
          return true;
        }
        return ck.startsWith(q) || ck.includes(q);
      })
      .slice(0, 6);
  }

  function selectPlayerForSlot(slot: PlayerSlotId, chosenName: string) {
    if (slot === "a1") {
      setPlayerA1(chosenName);
      setFocusedSlot("a2");
    } else if (slot === "a2") {
      setPlayerA2(chosenName);
      setFocusedSlot("b1");
    } else if (slot === "b1") {
      setPlayerB1(chosenName);
      setFocusedSlot("b2");
    } else {
      setPlayerB2(chosenName);
      setFocusedSlot(null);
    }
  }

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
      setScoringSide("a");
      setDealPointsInput("");
      setDealConfirmedMsg(null);
      setPlayerA2("");
      setPlayerB1("");
      setPlayerB2("");
      setFocusedSlot(null);
      playBuiltinSoundPreset("hog_rider");
    } catch (err) {
      let msg = "Renseigne les 4 joueurs autour de la table.";
      if (err instanceof Error) {
        msg = err.message;
      }
      setSetupError(msg);
    }
  }

  function commitDealPoints(rawPoints: number) {
    if (activeGame === null) {
      return;
    }
    setDealError(null);
    if (!Number.isFinite(rawPoints) || rawPoints <= 0 || rawPoints > 5000) {
      setDealError("Choisis ou tape un nombre de points supérieur à 0.");
      return;
    }

    let pointsTeamA = 0;
    let pointsTeamB = 0;
    let scoringTeamLabel = `${activeGame.teamA[0]} & ${activeGame.teamA[1]}`;
    if (scoringSide === "a") {
      pointsTeamA = rawPoints;
      pointsTeamB = 0;
    } else {
      pointsTeamA = 0;
      pointsTeamB = rawPoints;
      scoringTeamLabel = `${activeGame.teamB[0]} & ${activeGame.teamB[1]}`;
    }

    const nextDealNum = activeGame.deals.length + 1;

    const updatedGames = addDealToCasualGameInStore({
      gameId: activeGame.id,
      pointsTeamA,
      pointsTeamB,
      specialTag,
    });

    const refreshed = updatedGames.find((g) => g.id === activeGame?.id);
    if (refreshed !== undefined && refreshed.status === "completed") {
      if (refreshed.winnerSide === "team_a") {
        playMatchOutcomeSound("win");
      } else {
        playMatchOutcomeSound("lose");
      }
      maybeOpenFeedbackPopup();
    } else if (nextDealNum === 3) {
      maybeOpenFeedbackPopup();
    }

    setDealPointsInput("");
    setSpecialTag(null);
    setDealConfirmedMsg(
      `Donne #${nextDealNum} enregistrée : +${rawPoints} pts pour ${scoringTeamLabel} !`,
    );
  }

  function handleAddDealForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = Number.parseInt(dealPointsInput.trim() || "0", 10);
    commitDealPoints(parsed);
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

  function renderPlayerSlotInput(params: {
    slot: PlayerSlotId;
    placeholder: string;
    value: string;
    onChange: (val: string) => void;
  }) {
    const isFocused = focusedSlot === params.slot;
    const suggestions = getSuggestionsForSlot(params.slot, params.value);

    return (
      <div style={{ position: "relative" }}>
        <input
          type="text"
          className="jouer-input-soft"
          placeholder={params.placeholder}
          value={params.value}
          onFocus={() => setFocusedSlot(params.slot)}
          onBlur={() => {
            window.setTimeout(() => {
              setFocusedSlot((prev) => {
                if (prev === params.slot) {
                  return null;
                }
                return prev;
              });
            }, 160);
          }}
          onChange={(e) => {
            params.onChange(e.target.value);
            setFocusedSlot(params.slot);
          }}
          autoComplete="off"
        />

        {isFocused && suggestions.length > 0 && (
          <div
            role="listbox"
            style={{
              position: "absolute",
              top: "calc(100% + 4px)",
              left: 0,
              right: 0,
              zIndex: 60,
              backgroundColor: "var(--bg-surface, #fffdf8)",
              color: "var(--ink-primary, #181310)",
              border: "2px solid var(--accent-amber)",
              borderRadius: "12px",
              boxShadow: "0 14px 32px rgba(22, 18, 16, 0.28)",
              overflow: "hidden",
              display: "flex",
              flexDirection: "column",
            }}
          >
            {suggestions.map((cand) => (
              <button
                key={cand.name}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  selectPlayerForSlot(params.slot, cand.name);
                }}
                style={{
                  width: "100%",
                  padding: "9px 12px",
                  border: "none",
                  borderBottom: "1px solid var(--border-subtle)",
                  backgroundColor: "transparent",
                  color: "var(--ink-primary)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "8px",
                  fontSize: "13.5px",
                  fontWeight: 700,
                  cursor: "pointer",
                  textAlign: "left",
                }}
              >
                <span>{cand.name}</span>
                {cand.isVerified && (
                  <span
                    className="badge badge-pass"
                    style={{ fontSize: "10px", padding: "1px 6px" }}
                  >
                    Connecté
                  </span>
                )}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  let activeTargetLabel = "Score libre";
  if (activeGame !== null && activeGame.targetScore !== null) {
    activeTargetLabel = `Objectif ${activeGame.targetScore} pts`;
  }

  // Apercu de l'enjeu Elo facon chess.com (Elo moyen des duos + gain/perte possibles)
  const eloLookup = (name: string): number => {
    const found = eloByKey.get(normalizeComparisonKey(name));
    if (found !== undefined) {
      return found;
    }
    return INITIAL_ELO_RATING;
  };
  let eloStakes: ReturnType<typeof previewEloStakes> | null = null;
  if (activeGame !== null) {
    const eloA =
      (eloLookup(activeGame.teamA[0]) + eloLookup(activeGame.teamA[1])) / 2;
    const eloB =
      (eloLookup(activeGame.teamB[0]) + eloLookup(activeGame.teamB[1])) / 2;
    eloStakes = previewEloStakes({
      teamAElo: eloA,
      teamBElo: eloB,
      targetScore: activeGame.targetScore,
      currentScoreA: activeGame.scoreA,
      currentScoreB: activeGame.scoreB,
    });
  }

  let selectedScoringTeamName = "";
  if (activeGame !== null) {
    if (scoringSide === "a") {
      selectedScoringTeamName = `${activeGame.teamA[0]} & ${activeGame.teamA[1]}`;
    } else {
      selectedScoringTeamName = `${activeGame.teamB[0]} & ${activeGame.teamB[1]}`;
    }
  }

  const parsedCurrentPts = Number.parseInt(dealPointsInput.trim() || "0", 10);
  let validateDealBtnText = `Valider la donne pour ${selectedScoringTeamName}`;
  if (Number.isFinite(parsedCurrentPts) && parsedCurrentPts > 0) {
    validateDealBtnText = `Valider +${parsedCurrentPts} pts pour ${selectedScoringTeamName}`;
  }

  let sideABorder = "1px solid rgba(255, 253, 248, 0.18)";
  let sideABg = "rgba(255, 253, 248, 0.06)";
  let sideAColor = "#f7f2e8";
  if (scoringSide === "a") {
    sideABorder = "2px solid #e8a628";
    sideABg = "#e8a628";
    sideAColor = "#161210";
  }

  let sideBBorder = "1px solid rgba(255, 253, 248, 0.18)";
  let sideBBg = "rgba(255, 253, 248, 0.06)";
  let sideBColor = "#f7f2e8";
  if (scoringSide === "b") {
    sideBBorder = "2px solid #e8a628";
    sideBBg = "#e8a628";
    sideBColor = "#161210";
  }

  const seenSet = new Set(seenGameIds);

  return (
    <div className="jouer-shell">
      {/* EN-TETE EPURE + NAVIGATION 2 ONGLETS AVEC PASTILLE NOTIFICATION */}
      <header className="jouer-topbar">
        <div>
          <span className="eyebrow">Table au BAR · Classement Saison</span>
          <h1 className="jouer-title">Ma Table au BAR</h1>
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
            <span>Ma Table</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "history"}
            className="jouer-tab-btn"
            data-active={String(activeTab === "history")}
            onClick={() => setActiveTab("history")}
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
          ONGLET 1 : MA TABLE EN COURS OU CREATION D'UNE NOUVELLE TABLE
         ==================================================================== */}
      {activeTab === "play" && (
        <>
          {/* SELECTEUR SI LE JOUEUR A PLUSIEURS PARTIES EN COURS A SON NOM */}
          {myInProgressGames.length > 1 && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "6px",
                flexWrap: "wrap",
              }}
            >
              <span style={{ fontSize: "12px", fontWeight: 700, color: "var(--ink-muted)" }}>
                Tes parties en cours :
              </span>
              {myInProgressGames.map((mg) => (
                <button
                  key={mg.id}
                  type="button"
                  className="pool-pill-btn"
                  data-active={String(activeGame?.id === mg.id)}
                  onClick={() => setActiveGameId(mg.id)}
                >
                  <span>
                    {mg.teamA[0]}/{mg.teamA[1]} vs {mg.teamB[0]}/{mg.teamB[1]}
                  </span>
                </button>
              ))}
            </div>
          )}

          {/* PARTIE ACTIVE DU JOUEUR */}
          {activeGame !== null && (
            <section className="jouer-live-board" aria-label="Partie en cours">
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "8px",
                  flexWrap: "wrap",
                  fontSize: "12px",
                  color: "#d5c7b8",
                }}
              >
                <span>
                  {activeGame.locationLabel} · {activeTargetLabel} ·{" "}
                  <strong className="tabular-nums" style={{ color: "#e8a628" }}>
                    {activeGame.deals.length} donne(s) validée(s)
                  </strong>
                </span>

                <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                  {/* Annulation sans perte de points autorisee UNIQUEMENT si moins de 2 donnes jouees */}
                  {activeGame.deals.length < 2 &&
                    activeGame.status === "in_progress" && (
                      <button
                        type="button"
                        onClick={() => {
                          deleteCasualGameFromStore(activeGame.id);
                          setActiveGameId(null);
                        }}
                        style={{
                          padding: "4px 10px",
                          borderRadius: "999px",
                          border: "1px solid rgba(200, 52, 43, 0.5)",
                          background: "rgba(200, 52, 43, 0.16)",
                          color: "#ffb4ae",
                          fontSize: "11.5px",
                          fontWeight: 700,
                          cursor: "pointer",
                        }}
                      >
                        Annuler la partie (0–1 donne)
                      </button>
                    )}

                  {activeGame.deals.length >= 2 &&
                    activeGame.status === "in_progress" && (
                      <span
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "4px",
                          fontSize: "11px",
                          color: "#d5c7b8",
                        }}
                        title="À partir de 2 donnes jouées, la partie ne peut plus être supprimée pour éviter les triches"
                      >
                        <LockIcon size={12} />
                        <span>Verrouillée (2+ donnes)</span>
                      </span>
                    )}
                </div>
              </div>

              {/* TABLEAU D'AFFICHAGE DES SCORES */}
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

              {/* ENJEU ELO FACON CHESS.COM */}
              {eloStakes !== null && activeGame.status === "in_progress" && (
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: "6px",
                    padding: "10px 12px",
                    borderRadius: "12px",
                    backgroundColor: "rgba(255, 253, 248, 0.06)",
                    border: "1px solid rgba(255, 253, 248, 0.12)",
                    fontSize: "12.5px",
                    color: "#f7f2e8",
                  }}
                >
                  <span
                    style={{
                      fontSize: "11px",
                      fontWeight: 800,
                      letterSpacing: "0.05em",
                      textTransform: "uppercase",
                      color: "#e8a628",
                    }}
                  >
                    Enjeu Elo de la partie
                  </span>
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "1fr 1fr",
                      gap: "8px",
                    }}
                  >
                    <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
                      <span style={{ color: "#d5c7b8" }}>
                        {activeGame.teamA[0]} &amp; {activeGame.teamA[1]}
                      </span>
                      <strong className="font-display tabular-nums" style={{ fontSize: "18px" }}>
                        {eloStakes.teamAElo} Elo · {eloStakes.winChanceAPercent}%
                      </strong>
                      {eloStakes.countsElo && (
                        <span className="tabular-nums">
                          Victoire{" "}
                          <strong style={{ color: "#7fd19b" }}>
                            +{eloStakes.sideA.winMin} à +{eloStakes.sideA.winMax}
                          </strong>
                          <br />
                          Défaite{" "}
                          <strong style={{ color: "#ff9a92" }}>
                            {eloStakes.sideA.lossMin}
                          </strong>
                        </span>
                      )}
                    </div>
                    <div
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: "2px",
                        textAlign: "right",
                      }}
                    >
                      <span style={{ color: "#d5c7b8" }}>
                        {activeGame.teamB[0]} &amp; {activeGame.teamB[1]}
                      </span>
                      <strong className="font-display tabular-nums" style={{ fontSize: "18px" }}>
                        {eloStakes.teamBElo} Elo · {eloStakes.winChanceBPercent}%
                      </strong>
                      {eloStakes.countsElo && (
                        <span className="tabular-nums">
                          Victoire{" "}
                          <strong style={{ color: "#7fd19b" }}>
                            +{eloStakes.sideB.winMin} à +{eloStakes.sideB.winMax}
                          </strong>
                          <br />
                          Défaite{" "}
                          <strong style={{ color: "#ff9a92" }}>
                            {eloStakes.sideB.lossMin}
                          </strong>
                        </span>
                      )}
                    </div>
                  </div>
                  {eloStakes.countsElo && (
                    <span style={{ fontSize: "11px", color: "#d5c7b8" }}>
                      Gain du vainqueur selon l&apos;écart : serrée (&lt; 100 pts) ×0.75 · nette (100–299) ×1 · large (300–599) ×1.25 · écrasement (600+) ×1.5. La défaite est allégée (−25 %) et fixe peu importe l&apos;écart.
                    </span>
                  )}
                  {eloStakes.countsElo &&
                    eloStakes.currentIfLeaderWins !== null &&
                    eloStakes.currentMarginLabel !== null && (
                      <span style={{ fontSize: "11.5px", color: "#f7f2e8" }}>
                        Écart actuel → <strong>{eloStakes.currentMarginLabel}</strong> : si{" "}
                        {eloStakes.currentIfLeaderWins.leader === "team_a" &&
                          `${activeGame.teamA[0]} & ${activeGame.teamA[1]}`}
                        {eloStakes.currentIfLeaderWins.leader === "team_b" &&
                          `${activeGame.teamB[0]} & ${activeGame.teamB[1]}`}{" "}
                        gagnent avec cet écart :{" "}
                        <strong style={{ color: "#7fd19b" }}>
                          +{eloStakes.currentIfLeaderWins.gain}
                        </strong>{" "}
                        /{" "}
                        <strong style={{ color: "#ff9a92" }}>
                          {eloStakes.currentIfLeaderWins.loss}
                        </strong>{" "}
                        pour les autres.
                      </span>
                    )}
                  <span style={{ fontSize: "11px", color: "#d5c7b8" }}>
                    {!eloStakes.countsElo &&
                      "Objectif < 500 pts : partie express, seul le goal-average compte (0 Elo)."}
                    {eloStakes.countsElo &&
                      eloStakes.winChanceAPercent > eloStakes.winChanceBPercent &&
                      `${activeGame.teamA[0]} & ${activeGame.teamA[1]} sont favoris (courbe coinche adoucie 25 %–75 % : enjeu modéré pour jouer contre tout le monde).`}
                    {eloStakes.countsElo &&
                      eloStakes.winChanceBPercent > eloStakes.winChanceAPercent &&
                      `${activeGame.teamB[0]} & ${activeGame.teamB[1]} sont favoris (courbe coinche adoucie 25 %–75 % : enjeu modéré pour jouer contre tout le monde).`}
                    {eloStakes.countsElo &&
                      eloStakes.winChanceAPercent === eloStakes.winChanceBPercent &&
                      "Duos de même niveau : enjeu équilibré (défaite allégée)."}
                  </span>
                </div>
              )}

              {dealConfirmedMsg !== null && (
                <div
                  className="banner banner-pass"
                  role="status"
                  style={{ padding: "8px 12px", fontSize: "13px" }}
                >
                  <CheckIcon size={15} />
                  <span>{dealConfirmedMsg}</span>
                </div>
              )}

              {/* SAISIE ULTRA-CLAIRE EN 3 ETAPES (1 SEULE EQUIPE MARQUE A LA FOIS) */}
              {activeGame.status === "in_progress" && (
                <form
                  onSubmit={handleAddDealForm}
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: "12px",
                    padding: "14px",
                    borderRadius: "16px",
                    backgroundColor: "rgba(255, 253, 248, 0.04)",
                    border: "1px solid rgba(255, 253, 248, 0.1)",
                  }}
                  noValidate
                >
                  {/* ETAPE 1 : CHOISIR L'EQUIPE QUI MARQUE LA DONNE */}
                  <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                    <span
                      style={{
                        fontSize: "11.5px",
                        fontWeight: 800,
                        letterSpacing: "0.05em",
                        textTransform: "uppercase",
                        color: "#e8a628",
                      }}
                    >
                      1. Qui marque les points de la donne #{activeGame.deals.length + 1} ?
                    </span>

                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "1fr 1fr",
                        gap: "8px",
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setScoringSide("a");
                          setDealError(null);
                        }}
                        style={{
                          minHeight: "44px",
                          padding: "8px 10px",
                          borderRadius: "12px",
                          border: sideABorder,
                          backgroundColor: sideABg,
                          color: sideAColor,
                          fontFamily: "var(--font-display)",
                          fontSize: "16px",
                          fontWeight: 800,
                          textTransform: "uppercase",
                          cursor: "pointer",
                        }}
                      >
                        {activeGame.teamA[0]} &amp; {activeGame.teamA[1]}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setScoringSide("b");
                          setDealError(null);
                        }}
                        style={{
                          minHeight: "44px",
                          padding: "8px 10px",
                          borderRadius: "12px",
                          border: sideBBorder,
                          backgroundColor: sideBBg,
                          color: sideBColor,
                          fontFamily: "var(--font-display)",
                          fontSize: "16px",
                          fontWeight: 800,
                          textTransform: "uppercase",
                          cursor: "pointer",
                        }}
                      >
                        {activeGame.teamB[0]} &amp; {activeGame.teamB[1]}
                      </button>
                    </div>
                  </div>

                  {/* ETAPE 2 : CHOISIR OU TAPER LES POINTS */}
                  <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                    <span
                      style={{
                        fontSize: "11.5px",
                        fontWeight: 800,
                        letterSpacing: "0.05em",
                        textTransform: "uppercase",
                        color: "#d5c7b8",
                      }}
                    >
                      2. Combien de points pour {selectedScoringTeamName} ? (l&apos;autre équipe marque 0)
                    </span>

                    <div className="quick-chips">
                      {QUICK_DEAL_PTS.map((val) => {
                        const isSelectedChip = parsedCurrentPts === val;
                        let chipBg = "rgba(255, 253, 248, 0.08)";
                        let chipColor = "#f7f2e8";
                        if (isSelectedChip) {
                          chipBg = "#e8a628";
                          chipColor = "#161210";
                        }
                        return (
                          <button
                            key={val}
                            type="button"
                            className="chip-btn"
                            style={{
                              borderRadius: "10px",
                              backgroundColor: chipBg,
                              color: chipColor,
                              borderColor: "rgba(232, 166, 40, 0.4)",
                            }}
                            onClick={() => {
                              setDealPointsInput(String(val));
                              setDealError(null);
                            }}
                          >
                            +{val}
                          </button>
                        );
                      })}
                    </div>

                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "10px",
                        flexWrap: "wrap",
                      }}
                    >
                      <input
                        type="text"
                        inputMode="numeric"
                        className="jouer-input-soft tabular-nums"
                        style={{
                          maxWidth: "160px",
                          textAlign: "center",
                          fontSize: "20px",
                          fontWeight: 800,
                        }}
                        placeholder="Autre score..."
                        value={dealPointsInput}
                        onChange={(e) => setDealPointsInput(e.target.value)}
                      />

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
                    </div>
                  </div>

                  {dealError !== null && (
                    <div className="banner banner-fail">{dealError}</div>
                  )}

                  {/* ETAPE 3 : BOUTON GEANT DE VALIDATION */}
                  <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                    <button
                      type="submit"
                      className="btn btn-primary"
                      style={{
                        flex: 1,
                        minHeight: "48px",
                        borderRadius: "12px",
                        fontSize: "15px",
                      }}
                    >
                      <CheckIcon size={18} />
                      <span>{validateDealBtnText}</span>
                    </button>

                    {activeGame.deals.length > 0 && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        style={{ borderRadius: "12px" }}
                        onClick={() => {
                          if (activeGame !== null) {
                            undoLastDealInCasualGameStore(activeGame.id);
                            setDealConfirmedMsg("Dernière donne annulée.");
                          }
                        }}
                      >
                        Corriger dernière donne
                      </button>
                    )}

                    {activeGame.scoreA !== activeGame.scoreB &&
                      activeGame.deals.length > 0 && (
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
                              maybeOpenFeedbackPopup();
                            }
                          }}
                        >
                          Terminer la partie
                        </button>
                      )}
                  </div>
                </form>
              )}

              {/* RECAPITULATIF DES DONNES DEJA VALIDEES SUR CETTE PARTIE */}
              {activeGame.deals.length > 0 && (
                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    gap: "6px",
                    paddingTop: "4px",
                  }}
                >
                  {activeGame.deals.map((d) => (
                    <span
                      key={d.id}
                      className="tabular-nums"
                      style={{
                        fontSize: "11.5px",
                        fontWeight: 700,
                        padding: "3px 9px",
                        borderRadius: "999px",
                        backgroundColor: "rgba(255, 253, 248, 0.08)",
                        color: "#f7f2e8",
                      }}
                    >
                      Donne #{d.dealNumber} : {d.pointsTeamA} – {d.pointsTeamB}
                    </span>
                  ))}
                </div>
              )}

              {activeGame.status === "completed" && (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "10px",
                    flexWrap: "wrap",
                    paddingTop: "8px",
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
                    <span>
                      {Math.max(activeGame.scoreA, activeGame.scoreB) >= 1000 &&
                        "Partie complète (≥ 1000 pts) : plein Elo (K=32) calculé au Classement !"}
                      {Math.max(activeGame.scoreA, activeGame.scoreB) >= 500 &&
                        Math.max(activeGame.scoreA, activeGame.scoreB) < 1000 &&
                        "Partie courte (500–999 pts) : demi-Elo (K=16) calculé au Classement !"}
                      {Math.max(activeGame.scoreA, activeGame.scoreB) < 500 &&
                        "Partie express (< 500 pts) : seul le goal-average (+/-) est compté (0 Elo)."}
                    </span>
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
                        setDealConfirmedMsg(null);
                      }}
                    >
                      Revanche (mêmes joueurs)
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-secondary"
                      style={{ borderRadius: "10px" }}
                      onClick={() => {
                        setActiveGameId(null);
                        setDealConfirmedMsg(null);
                      }}
                    >
                      Nouvelle table
                    </button>
                  </div>
                </div>
              )}
            </section>
          )}

          {/* CREATION FLUIDE D'UNE NOUVELLE PARTIE AVEC MENU DEROULANT DES JOUEURS CONNECTES */}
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
                  Nouvelle table au BAR
                </h2>
                <p
                  style={{
                    margin: "2px 0 0",
                    fontSize: "12.5px",
                    color: "var(--ink-muted)",
                  }}
                >
                  Tape la 1re lettre d&apos;un joueur (ex. « B » pour Bouboule) pour
                  le choisir dans la liste des comptes connectés.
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
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "5px",
                      fontSize: "11.5px",
                      fontWeight: 800,
                      letterSpacing: "0.05em",
                      textTransform: "uppercase",
                      color: "#a64622",
                    }}
                  >
                    <UsersIcon size={13} />
                    <span>Équipe 1 (Ton duo)</span>
                  </span>

                  {renderPlayerSlotInput({
                    slot: "a1",
                    placeholder: "Joueur 1 (Toi)",
                    value: playerA1,
                    onChange: setPlayerA1,
                  })}

                  {renderPlayerSlotInput({
                    slot: "a2",
                    placeholder: "Ton partenaire (tape la 1re lettre...)",
                    value: playerA2,
                    onChange: setPlayerA2,
                  })}
                </div>

                <div className="jouer-side-card" data-side="b">
                  <span
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "5px",
                      fontSize: "11.5px",
                      fontWeight: 800,
                      letterSpacing: "0.05em",
                      textTransform: "uppercase",
                      color: "var(--ink-muted)",
                    }}
                  >
                    <UsersIcon size={13} />
                    <span>Équipe 2 (Adversaires)</span>
                  </span>

                  {renderPlayerSlotInput({
                    slot: "b1",
                    placeholder: "Adversaire 1 (tape la 1re lettre...)",
                    value: playerB1,
                    onChange: setPlayerB1,
                  })}

                  {renderPlayerSlotInput({
                    slot: "b2",
                    placeholder: "Adversaire 2 (tape la 1re lettre...)",
                    value: playerB2,
                    onChange: setPlayerB2,
                  })}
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
                <span>Ouvrir cette table</span>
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
                Une partie ne peut être annulée que si moins de 2 donnes ont été
                jouées. En cas d&apos;erreur ou de triche, clique sur « Signaler ».
              </p>
            </div>

            <div
              style={{
                display: "flex",
                gap: "8px",
                alignItems: "center",
                flexWrap: "wrap",
              }}
            >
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
                placeholder="Filtrer par joueur..."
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
              const canCancelFree = g.deals.length < 2;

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
                      <span>
                        {formatDateShort(g.createdAt)} · {g.deals.length} donne(s)
                      </span>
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

                    <div
                      style={{
                        display: "inline-flex",
                        gap: "6px",
                        flexWrap: "wrap",
                      }}
                    >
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

                      {g.status === "in_progress" && isUserInGame(g) && (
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
                          Ouvrir ma table
                        </button>
                      )}

                      {canCancelFree && isUserInGame(g) && (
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
                            deleteCasualGameFromStore(g.id);
                            if (activeGameId === g.id) {
                              setActiveGameId(null);
                            }
                          }}
                        >
                          Annuler (&lt; 2 donnes)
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
                          Fermer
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

      <SiteFeedbackPopup
        open={feedbackPopupOpen}
        authorLabel={account?.pseudo ?? playerA1.trim()}
        onClose={() => setFeedbackPopupOpen(false)}
        onNeverShowAgain={() => {
          setFeedbackPopupOpen(false);
          setFeedbackShownInSession(true);
        }}
      />
    </div>
  );
}
