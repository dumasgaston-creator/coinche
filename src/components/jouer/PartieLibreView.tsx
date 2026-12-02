"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  playBuiltinSoundPreset,
  playMatchOutcomeSound,
  readSoundEnabledPreference,
} from "@/components/live/sound-engine";
import {
  CasualMemePopup,
  type CasualMemeEventKind,
  type CasualMemePopupPayload,
} from "@/components/jouer/CasualMemePopup";
import {
  CASUAL_MEMES_PREF_EVENT,
  readCasualMemesEnabled,
  writeCasualMemesEnabled,
} from "@/lib/memes/casual-meme-prefs";
import {
  pickNonRepeatingMeme,
  type MemeCategory,
} from "@/lib/memes/meme-bank";
import { useMemeBankStore } from "@/lib/memes/use-meme-bank";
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
  80, 90, 100, 110, 120, 130, 140, 150, 160, 170,
];

type DealMultiplier = "normal" | "coinche" | "surcoinche";
type SpecialBidKind = "capot" | "generale" | null;
type BeloteMode = "none" | "defensive" | "scoring" | "taker_rule";

function formatDealSpecialTagLabel(tag: CasualSpecialTag): string | null {
  if (tag === "capot") {
    return "Capot";
  }
  if (tag === "generale") {
    return "Générale";
  }
  if (tag === "coinche") {
    return "Coinche ×2";
  }
  if (tag === "surcoinche") {
    return "Surcoinche ×4";
  }
  if (tag === "belote") {
    return "Belote +20";
  }
  if (tag === "parlante") {
    return "Parlante 160";
  }
  return null;
}

interface ScoreFlashState {
  deltaLabel: string;
  teamALabel: string;
  teamBLabel: string;
  scoreA: number;
  scoreB: number;
  highlightSide: "a" | "b" | "both";
}

const TARGET_OPTIONS: ReadonlyArray<{ label: string; value: number | null }> = [
  { label: "500", value: 500 },
  { label: "1000", value: 1000 },
  { label: "1500", value: 1500 },
  { label: "Libre", value: null },
];

const DISPUTE_REASONS: readonly string[] = [
  "Triche / Score trafiqué",
  "Erreur de points sur cette donne",
  "Je n'ai pas joué cette partie",
  "Alliance entre joueurs",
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
  const { bank: memeBank } = useMemeBankStore();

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
  const [dealMultiplier, setDealMultiplier] = useState<DealMultiplier>("normal");
  const [specialBid, setSpecialBid] = useState<SpecialBidKind>(null);
  const [beloteMode, setBeloteMode] = useState<BeloteMode>("none");
  const [showEloStakes, setShowEloStakes] = useState<boolean>(false);
  const [dealError, setDealError] = useState<string | null>(null);
  const [dealConfirmedMsg, setDealConfirmedMsg] = useState<string | null>(null);

  const [casualMemesEnabled, setCasualMemesEnabled] = useState<boolean>(true);
  const [activeMemePopup, setActiveMemePopup] =
    useState<CasualMemePopupPayload | null>(null);
  const [scoreFlash, setScoreFlash] = useState<ScoreFlashState | null>(null);
  const scoreFlashTimerRef = useRef<number | null>(null);

  const [historySearch, setHistorySearch] = useState<string>("");
  const [seenGameIds, setSeenGameIds] = useState<string[]>([]);
  const [expandedHistoryGameId, setExpandedHistoryGameId] = useState<
    string | null
  >(null);
  const [reportingGameId, setReportingGameId] = useState<string | null>(null);
  const [reportingDealNumber, setReportingDealNumber] = useState<number | null>(
    null,
  );
  const [reportReason, setReportReason] = useState<string>(
    DISPUTE_REASONS[0] ?? "Triche / Score trafiqué",
  );
  const [reportCustomNote, setReportCustomNote] = useState<string>("");
  const [reportFeedback, setReportFeedback] = useState<string | null>(null);
  const [feedbackPopupOpen, setFeedbackPopupOpen] = useState<boolean>(false);
  const [feedbackShownInSession, setFeedbackShownInSession] =
    useState<boolean>(false);

  const triggerScoreFlash = useCallback((nextFlash: ScoreFlashState) => {
    if (scoreFlashTimerRef.current !== null) {
      window.clearTimeout(scoreFlashTimerRef.current);
    }
    setScoreFlash(nextFlash);
    scoreFlashTimerRef.current = window.setTimeout(() => {
      setScoreFlash(null);
      scoreFlashTimerRef.current = null;
    }, 1700);
  }, []);

  const triggerCasualMemeAndSound = useCallback(
    (eventKind: CasualMemeEventKind, subtitle: string) => {
      // 1. Joue toujours le son si l'audio est active
      if (readSoundEnabledPreference()) {
        if (eventKind === "start") {
          playBuiltinSoundPreset("hog_rider");
        } else if (eventKind === "surcoinche") {
          playBuiltinSoundPreset("gong_surcoinche");
        } else if (eventKind === "coinche") {
          playBuiltinSoundPreset("vine_boom");
        } else if (eventKind === "capot") {
          playBuiltinSoundPreset("mlg_airhorn");
        } else if (eventKind === "generale") {
          playBuiltinSoundPreset("eagle_screech");
        } else if (eventKind === "finish_win") {
          playMatchOutcomeSound("win");
        } else if (eventKind === "finish_lose") {
          playMatchOutcomeSound("lose");
        }
      }

      // 2. Pop-up meme uniquement si l'utilisateur n'a pas opt-out, avec uniquement les memes valides par l'Admin
      if (!readCasualMemesEnabled()) {
        return;
      }

      let category: MemeCategory = "ambiance";
      let headline = "C'est parti !";
      if (eventKind === "start") {
        category = "ambiance";
        headline = "Nouvelle partie au BAR";
      } else if (eventKind === "coinche") {
        category = "coinche";
        headline = "COINCHE ×2 !";
      } else if (eventKind === "surcoinche") {
        category = "coinche";
        headline = "SURCOINCHE ×4 !";
      } else if (eventKind === "capot") {
        category = "capot";
        headline = "CAPOT VALIDÉ !";
      } else if (eventKind === "generale") {
        category = "generale";
        headline = "GÉNÉRALE !";
      } else if (eventKind === "finish_win") {
        category = "capot";
        headline = "VICTOIRE !";
      } else if (eventKind === "finish_lose") {
        category = "chute";
        headline = "FIN DE PARTIE !";
      }

      const approvedMemes = memeBank.items.filter(
        (m) => m.status === "approved",
      );
      const chosen = pickNonRepeatingMeme(approvedMemes, category);
      if (chosen === null) {
        return;
      }

      setActiveMemePopup({
        id: `cmeme-${Date.now()}`,
        eventKind,
        headline,
        subtitle,
        meme: chosen,
      });
    },
    [memeBank.items],
  );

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
    setCasualMemesEnabled(readCasualMemesEnabled());
    const savedId = readStoredActiveGameId();
    if (savedId !== null) {
      setActiveGameIdState(savedId);
    }

    const onMemePrefChange = () => {
      setCasualMemesEnabled(readCasualMemesEnabled());
    };
    window.addEventListener(CASUAL_MEMES_PREF_EVENT, onMemePrefChange);
    return () => {
      window.removeEventListener(CASUAL_MEMES_PREF_EVENT, onMemePrefChange);
      if (scoreFlashTimerRef.current !== null) {
        window.clearTimeout(scoreFlashTimerRef.current);
      }
    };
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
      triggerCasualMemeAndSound(
        "start",
        `${created.teamA[0]} & ${created.teamA[1]} vs ${created.teamB[0]} & ${created.teamB[1]}`,
      );
    } catch (err) {
      let msg = "Renseigne les 4 joueurs autour de la table.";
      if (err instanceof Error) {
        msg = err.message;
      }
      setSetupError(msg);
    }
  }

  /**
   * Ajout direct en 1 clic de +20 pts Belote defensive (ou Belote seule) sans resaisir un contrat.
   */
  function handleQuickBeloteDirect(side: "a" | "b") {
    if (activeGame === null || activeGame.status !== "in_progress") {
      return;
    }
    setDealError(null);
    let pointsTeamA = 0;
    let pointsTeamB = 0;
    let teamLabel = `${activeGame.teamA[0]} & ${activeGame.teamA[1]}`;
    if (side === "a") {
      pointsTeamA = 20;
    } else {
      pointsTeamB = 20;
      teamLabel = `${activeGame.teamB[0]} & ${activeGame.teamB[1]}`;
    }

    const updatedGames = addDealToCasualGameInStore({
      gameId: activeGame.id,
      pointsTeamA,
      pointsTeamB,
      specialTag: "belote",
    });

    const refreshed = updatedGames.find((g) => g.id === activeGame.id);
    const nextScoreA = refreshed?.scoreA ?? activeGame.scoreA + pointsTeamA;
    const nextScoreB = refreshed?.scoreB ?? activeGame.scoreB + pointsTeamB;

    triggerScoreFlash({
      deltaLabel: `+20 Belote · ${teamLabel}`,
      teamALabel: `${activeGame.teamA[0]} & ${activeGame.teamA[1]}`,
      teamBLabel: `${activeGame.teamB[0]} & ${activeGame.teamB[1]}`,
      scoreA: nextScoreA,
      scoreB: nextScoreB,
      highlightSide: side,
    });

    if (refreshed !== undefined && refreshed.status === "completed") {
      if (refreshed.winnerSide === "team_a") {
        triggerCasualMemeAndSound(
          "finish_win",
          `${refreshed.teamA[0]} & ${refreshed.teamA[1]} remportent ${refreshed.scoreA} – ${refreshed.scoreB}`,
        );
      } else {
        triggerCasualMemeAndSound(
          "finish_lose",
          `${refreshed.teamB[0]} & ${refreshed.teamB[1]} remportent ${refreshed.scoreB} – ${refreshed.scoreA}`,
        );
      }
      maybeOpenFeedbackPopup();
    }

    setDealConfirmedMsg(`+20 pts (Belote défensive) ajoutés à ${teamLabel} !`);
  }

  function commitDealPoints(rawBasePoints: number) {
    if (activeGame === null) {
      return;
    }
    setDealError(null);
    const hasBeloteBonus =
      beloteMode === "defensive" || beloteMode === "scoring";
    let safeBase = 0;
    if (Number.isFinite(rawBasePoints) && rawBasePoints > 0) {
      safeBase = rawBasePoints;
    }

    if (safeBase > 5000) {
      setDealError("Le score de base dépasse le plafond autorisé (5000 pts).");
      return;
    }
    if (safeBase <= 0 && !hasBeloteBonus) {
      setDealError(
        "Choisis un palier, tape les points ou utilise un bouton +20 Belote.",
      );
      return;
    }

    let multiplierFactor = 1;
    if (dealMultiplier === "coinche") {
      multiplierFactor = 2;
    } else if (dealMultiplier === "surcoinche") {
      multiplierFactor = 4;
    }

    let finalScoringPoints = safeBase * multiplierFactor;
    let finalOtherPoints = 0;
    if (beloteMode === "scoring") {
      finalScoringPoints += 20;
    } else if (beloteMode === "defensive") {
      finalOtherPoints = 20;
    }

    if (finalScoringPoints > 5000) {
      setDealError("Le score calculé dépasse le plafond autorisé (5000 pts).");
      return;
    }

    let resolvedTag: CasualSpecialTag = null;
    if (dealMultiplier === "surcoinche") {
      resolvedTag = "surcoinche";
    } else if (dealMultiplier === "coinche") {
      resolvedTag = "coinche";
    } else if (specialBid === "generale") {
      resolvedTag = "generale";
    } else if (specialBid === "capot") {
      resolvedTag = "capot";
    } else if (safeBase === 0 && hasBeloteBonus) {
      resolvedTag = "belote";
    }

    let pointsTeamA = 0;
    let pointsTeamB = 0;
    let scoringTeamLabel = `${activeGame.teamA[0]} & ${activeGame.teamA[1]}`;
    let otherTeamLabel = `${activeGame.teamB[0]} & ${activeGame.teamB[1]}`;
    if (scoringSide === "a") {
      pointsTeamA = finalScoringPoints;
      pointsTeamB = finalOtherPoints;
    } else {
      pointsTeamA = finalOtherPoints;
      pointsTeamB = finalScoringPoints;
      scoringTeamLabel = `${activeGame.teamB[0]} & ${activeGame.teamB[1]}`;
      otherTeamLabel = `${activeGame.teamA[0]} & ${activeGame.teamA[1]}`;
    }

    const nextDealNum = activeGame.deals.length + 1;

    const updatedGames = addDealToCasualGameInStore({
      gameId: activeGame.id,
      pointsTeamA,
      pointsTeamB,
      specialTag: resolvedTag,
    });

    const refreshed = updatedGames.find((g) => g.id === activeGame?.id);
    const nextScoreA = refreshed?.scoreA ?? activeGame.scoreA + pointsTeamA;
    const nextScoreB = refreshed?.scoreB ?? activeGame.scoreB + pointsTeamB;

    let flashDeltaLabel = `+${finalScoringPoints} pts · ${scoringTeamLabel}`;
    let flashSide: "a" | "b" | "both" = scoringSide;
    if (finalScoringPoints === 0 && finalOtherPoints > 0) {
      flashDeltaLabel = `+${finalOtherPoints} Belote · ${otherTeamLabel}`;
      if (scoringSide === "a") {
        flashSide = "b";
      } else {
        flashSide = "a";
      }
    } else if (finalOtherPoints > 0) {
      flashDeltaLabel = `+${finalScoringPoints} / +${finalOtherPoints} Belote`;
      flashSide = "both";
    }

    if (refreshed !== undefined && refreshed.status === "completed") {
      if (refreshed.winnerSide === "team_a") {
        triggerCasualMemeAndSound(
          "finish_win",
          `${refreshed.teamA[0]} & ${refreshed.teamA[1]} gagnent ${refreshed.scoreA} – ${refreshed.scoreB}`,
        );
      } else {
        triggerCasualMemeAndSound(
          "finish_lose",
          `${refreshed.teamB[0]} & ${refreshed.teamB[1]} gagnent ${refreshed.scoreB} – ${refreshed.scoreA}`,
        );
      }
      maybeOpenFeedbackPopup();
    } else if (
      resolvedTag === "surcoinche" ||
      resolvedTag === "coinche" ||
      resolvedTag === "capot" ||
      resolvedTag === "generale"
    ) {
      triggerCasualMemeAndSound(
        resolvedTag,
        `+${finalScoringPoints} pts pour ${scoringTeamLabel} (${nextScoreA} – ${nextScoreB})`,
      );
      if (nextDealNum === 3) {
        maybeOpenFeedbackPopup();
      }
    } else {
      triggerScoreFlash({
        deltaLabel: flashDeltaLabel,
        teamALabel: `${activeGame.teamA[0]} & ${activeGame.teamA[1]}`,
        teamBLabel: `${activeGame.teamB[0]} & ${activeGame.teamB[1]}`,
        scoreA: nextScoreA,
        scoreB: nextScoreB,
        highlightSide: flashSide,
      });
      if (nextDealNum === 3) {
        maybeOpenFeedbackPopup();
      }
    }

    let confirmSuffix = "";
    if (finalOtherPoints > 0) {
      confirmSuffix = ` et +${finalOtherPoints} pts (Belote défensive) pour ${otherTeamLabel}`;
    } else if (beloteMode === "scoring") {
      confirmSuffix = " (dont +20 Belote)";
    }

    setDealPointsInput("");
    setDealMultiplier("normal");
    setSpecialBid(null);
    setBeloteMode("none");
    if (finalScoringPoints === 0 && finalOtherPoints > 0) {
      setDealConfirmedMsg(
        `Donne #${nextDealNum} : +${finalOtherPoints} pts (Belote défensive) pour ${otherTeamLabel} !`,
      );
    } else {
      setDealConfirmedMsg(
        `Donne #${nextDealNum} : +${finalScoringPoints} pts pour ${scoringTeamLabel}${confirmSuffix} !`,
      );
    }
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
    if (reportingDealNumber !== null) {
      fullReason = `[Donne #${reportingDealNumber}] ${fullReason}`;
    }
    if (reportCustomNote.trim().length > 0) {
      fullReason = `${fullReason} — ${reportCustomNote.trim()}`;
    }
    reportCasualGameDisputeInStore({
      gameId,
      reportedBy: reporter,
      reason: fullReason,
      dealNumber: reportingDealNumber,
    });
    setReportingGameId(null);
    setReportingDealNumber(null);
    setReportCustomNote("");
    setReportFeedback(
      "Signalement envoyé à l'Admin ! Il pourra vérifier les donnes, corriger le score ou sanctionner.",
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
  let selectedOtherTeamName = "";
  if (activeGame !== null) {
    if (scoringSide === "a") {
      selectedScoringTeamName = `${activeGame.teamA[0]} & ${activeGame.teamA[1]}`;
      selectedOtherTeamName = `${activeGame.teamB[0]} & ${activeGame.teamB[1]}`;
    } else {
      selectedScoringTeamName = `${activeGame.teamB[0]} & ${activeGame.teamB[1]}`;
      selectedOtherTeamName = `${activeGame.teamA[0]} & ${activeGame.teamA[1]}`;
    }
  }

  const parsedCurrentPts = Number.parseInt(dealPointsInput.trim() || "0", 10);
  const hasValidBasePts =
    Number.isFinite(parsedCurrentPts) && parsedCurrentPts > 0;

  let activeMultiplierFactor = 1;
  let activeMultiplierLabel = "";
  if (dealMultiplier === "coinche") {
    activeMultiplierFactor = 2;
    activeMultiplierLabel = "Coinche ×2";
  } else if (dealMultiplier === "surcoinche") {
    activeMultiplierFactor = 4;
    activeMultiplierLabel = "Surcoinche ×4";
  }

  let previewScoringPts = 0;
  let previewOtherPts = 0;
  if (hasValidBasePts) {
    previewScoringPts = parsedCurrentPts * activeMultiplierFactor;
    if (beloteMode === "scoring") {
      previewScoringPts += 20;
    } else if (beloteMode === "defensive") {
      previewOtherPts = 20;
    }
  }

  let baseBidLabel = `${parsedCurrentPts}`;
  if (specialBid === "capot") {
    baseBidLabel = `Capot (${parsedCurrentPts})`;
  } else if (specialBid === "generale") {
    baseBidLabel = `Générale (${parsedCurrentPts})`;
  }

  let dealCalculationSummary: string | null = null;
  if (
    hasValidBasePts &&
    (activeMultiplierFactor > 1 ||
      specialBid !== null ||
      beloteMode === "scoring" ||
      beloteMode === "defensive")
  ) {
    const parts: string[] = [];
    if (activeMultiplierFactor > 1) {
      parts.push(
        `${baseBidLabel} ×${activeMultiplierFactor} (${activeMultiplierLabel})`,
      );
    } else {
      parts.push(baseBidLabel);
    }
    if (beloteMode === "scoring") {
      parts.push("+ 20 (Belote)");
    }
    let summary = `Calcul : ${parts.join(" ")} = +${previewScoringPts} pts pour ${selectedScoringTeamName}`;
    if (previewOtherPts > 0) {
      summary = `${summary} · +20 pts (Belote défensive) pour ${selectedOtherTeamName}`;
    }
    dealCalculationSummary = summary;
  }

  let beloteRuleHint: string | null = null;
  if (beloteMode === "taker_rule") {
    if (hasValidBasePts && parsedCurrentPts >= 100) {
      beloteRuleHint = `Règle Coinch'Eirb : contrat ${parsedCurrentPts} avec Belote preneur → ${parsedCurrentPts - 20} pts de plis requis pour passer (hors points marqués, +0 pt bonus).`;
    } else if (hasValidBasePts && parsedCurrentPts < 100) {
      beloteRuleHint = `Règle Coinch'Eirb : sur un contrat de ${parsedCurrentPts} (< 100), la Belote ne baisse pas le seuil (${parsedCurrentPts} pts de plis requis, +0 pt bonus).`;
    } else {
      beloteRuleHint =
        "Règle Coinch'Eirb : la Belote preneur baisse le seuil de 20 pts à partir de 100 uniquement (hors points marqués).";
    }
  } else if (beloteMode === "defensive") {
    beloteRuleHint = `Belote défensive activée : ${selectedOtherTeamName} marque +20 pts sur cette donne.`;
  } else if (beloteMode === "scoring") {
    beloteRuleHint = `Belote +20 activée : +20 pts ajoutés à ${selectedScoringTeamName} (non multipliés par la coinche/surcoinche).`;
  }

  let validateDealBtnText = `Valider la donne pour ${selectedScoringTeamName}`;
  if (hasValidBasePts) {
    const tagParts: string[] = [];
    if (specialBid === "capot") {
      tagParts.push("Capot");
    } else if (specialBid === "generale") {
      tagParts.push("Générale");
    }
    if (dealMultiplier === "coinche") {
      tagParts.push("Coinche ×2");
    } else if (dealMultiplier === "surcoinche") {
      tagParts.push("Surcoinche ×4");
    }
    let tagSuffix = "";
    if (tagParts.length > 0) {
      tagSuffix = ` (${tagParts.join(" · ")})`;
    }
    validateDealBtnText = `Valider +${previewScoringPts} pts${tagSuffix} pour ${selectedScoringTeamName}`;
    if (previewOtherPts > 0) {
      validateDealBtnText = `${validateDealBtnText} + 20 Belote`;
    }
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

  let eloChevronTransform = "rotate(0deg)";
  if (showEloStakes) {
    eloChevronTransform = "rotate(180deg)";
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

                <div style={{ display: "flex", gap: "6px", alignItems: "center", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    onClick={() => {
                      const next = !casualMemesEnabled;
                      setCasualMemesEnabled(next);
                      writeCasualMemesEnabled(next);
                    }}
                    title="Activer ou désactiver les pop-ups mèmes en partie libre"
                    style={{
                      padding: "4px 9px",
                      borderRadius: "999px",
                      border: "1px solid rgba(247, 242, 232, 0.28)",
                      background: "rgba(255, 253, 248, 0.08)",
                      color: "#f7f2e8",
                      fontSize: "11px",
                      fontWeight: 700,
                      cursor: "pointer",
                    }}
                  >
                    {casualMemesEnabled && "Mèmes : ON"}
                    {!casualMemesEnabled && "Mèmes : OFF"}
                  </button>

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

              {/* ENJEU ELO EN MENU DEROULANT (REPLIE PAR DEFAUT) */}
              {eloStakes !== null && activeGame.status === "in_progress" && (
                <div
                  style={{
                    borderRadius: "12px",
                    backgroundColor: "rgba(255, 253, 248, 0.06)",
                    border: "1px solid rgba(255, 253, 248, 0.14)",
                    fontSize: "12.5px",
                    color: "#f7f2e8",
                    overflow: "hidden",
                  }}
                >
                  <button
                    type="button"
                    aria-expanded={showEloStakes}
                    onClick={() => setShowEloStakes((prev) => !prev)}
                    style={{
                      width: "100%",
                      padding: "9px 12px",
                      border: "none",
                      background: "transparent",
                      color: "#f7f2e8",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "8px",
                      cursor: "pointer",
                      textAlign: "left",
                    }}
                  >
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "8px",
                        flexWrap: "wrap",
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
                        Enjeu Elo
                      </span>
                      <span
                        className="tabular-nums"
                        style={{ fontSize: "12px", color: "#d5c7b8" }}
                      >
                        {eloStakes.teamAElo} vs {eloStakes.teamBElo} ·{" "}
                        {eloStakes.winChanceAPercent}% /{" "}
                        {eloStakes.winChanceBPercent}%
                      </span>
                    </span>

                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "4px",
                        fontSize: "11px",
                        fontWeight: 700,
                        color: "#e8a628",
                        flexShrink: 0,
                      }}
                    >
                      <span>{showEloStakes && "Masquer"}{!showEloStakes && "Détails"}</span>
                      <svg
                        width="14"
                        height="14"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                        style={{
                          transform: eloChevronTransform,
                          transition: "transform 160ms ease",
                        }}
                      >
                        <polyline points="6 9 12 15 18 9" />
                      </svg>
                    </span>
                  </button>

                  {showEloStakes && (
                    <div
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: "8px",
                        padding: "0 12px 12px",
                        borderTop: "1px solid rgba(255, 253, 248, 0.1)",
                        paddingTop: "10px",
                      }}
                    >
                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns: "1fr 1fr",
                          gap: "8px",
                        }}
                      >
                        <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
                          <span style={{ color: "#d5c7b8", fontSize: "11.5px" }}>
                            {activeGame.teamA[0]} &amp; {activeGame.teamA[1]}
                          </span>
                          <strong className="font-display tabular-nums" style={{ fontSize: "17px" }}>
                            {eloStakes.teamAElo} Elo · {eloStakes.winChanceAPercent}%
                          </strong>
                          {eloStakes.countsElo && (
                            <span className="tabular-nums" style={{ fontSize: "12px" }}>
                              Victoire{" "}
                              <strong style={{ color: "#7fd19b" }}>
                                +{eloStakes.sideA.winMin} à +{eloStakes.sideA.winMax}
                              </strong>
                              {" · "}Défaite{" "}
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
                          <span style={{ color: "#d5c7b8", fontSize: "11.5px" }}>
                            {activeGame.teamB[0]} &amp; {activeGame.teamB[1]}
                          </span>
                          <strong className="font-display tabular-nums" style={{ fontSize: "17px" }}>
                            {eloStakes.teamBElo} Elo · {eloStakes.winChanceBPercent}%
                          </strong>
                          {eloStakes.countsElo && (
                            <span className="tabular-nums" style={{ fontSize: "12px" }}>
                              Victoire{" "}
                              <strong style={{ color: "#7fd19b" }}>
                                +{eloStakes.sideB.winMin} à +{eloStakes.sideB.winMax}
                              </strong>
                              {" · "}Défaite{" "}
                              <strong style={{ color: "#ff9a92" }}>
                                {eloStakes.sideB.lossMin}
                              </strong>
                            </span>
                          )}
                        </div>
                      </div>

                      {eloStakes.countsElo &&
                        eloStakes.currentIfLeaderWins !== null &&
                        eloStakes.currentMarginLabel !== null && (
                          <span style={{ fontSize: "11.5px", color: "#f7f2e8" }}>
                            Écart actuel ({eloStakes.currentMarginLabel}) :{" "}
                            <strong style={{ color: "#7fd19b" }}>
                              +{eloStakes.currentIfLeaderWins.gain}
                            </strong>{" "}
                            /{" "}
                            <strong style={{ color: "#ff9a92" }}>
                              {eloStakes.currentIfLeaderWins.loss}
                            </strong>
                          </span>
                        )}

                      <span style={{ fontSize: "11px", color: "#d5c7b8" }}>
                        {!eloStakes.countsElo &&
                          "Objectif < 500 pts : goal-average seul (0 Elo)."}
                        {eloStakes.countsElo &&
                          "Écart = bonus vainqueur seul (×0.75 à ×1.5). Défaite allégée et fixe."}
                      </span>
                    </div>
                  )}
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

              {/* SAISIE COMPACTE EN 3 ETAPES + BELOTE 1-CLIC */}
              {activeGame.status === "in_progress" && (
                <form
                  onSubmit={handleAddDealForm}
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: "9px",
                    padding: "11px",
                    borderRadius: "14px",
                    backgroundColor: "rgba(255, 253, 248, 0.04)",
                    border: "1px solid rgba(255, 253, 248, 0.1)",
                  }}
                  noValidate
                >
                  {/* ETAPE 1 : CHOISIR L'EQUIPE QUI MARQUE LA DONNE */}
                  <div style={{ display: "flex", flexDirection: "column", gap: "5px" }}>
                    <span
                      style={{
                        fontSize: "11px",
                        fontWeight: 800,
                        letterSpacing: "0.05em",
                        textTransform: "uppercase",
                        color: "#e8a628",
                      }}
                    >
                      1. Qui marque la donne #{activeGame.deals.length + 1} ?
                    </span>

                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "1fr 1fr",
                        gap: "7px",
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setScoringSide("a");
                          setDealError(null);
                        }}
                        style={{
                          minHeight: "40px",
                          padding: "6px 8px",
                          borderRadius: "10px",
                          border: sideABorder,
                          backgroundColor: sideABg,
                          color: sideAColor,
                          fontFamily: "var(--font-display)",
                          fontSize: "15.5px",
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
                          minHeight: "40px",
                          padding: "6px 8px",
                          borderRadius: "10px",
                          border: sideBBorder,
                          backgroundColor: sideBBg,
                          color: sideBColor,
                          fontFamily: "var(--font-display)",
                          fontSize: "15.5px",
                          fontWeight: 800,
                          textTransform: "uppercase",
                          cursor: "pointer",
                        }}
                      >
                        {activeGame.teamB[0]} &amp; {activeGame.teamB[1]}
                      </button>
                    </div>
                  </div>

                  {/* ETAPE 2 : MENU DEROULANT HORIZONTAL 80 -> 170 (PALIERS DE 10) */}
                  <div style={{ display: "flex", flexDirection: "column", gap: "7px" }}>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: "6px",
                      }}
                    >
                      <span
                        style={{
                          fontSize: "11px",
                          fontWeight: 800,
                          letterSpacing: "0.05em",
                          textTransform: "uppercase",
                          color: "#d5c7b8",
                        }}
                      >
                        2. Palier (80 à 170)
                      </span>
                      <span
                        style={{
                          fontSize: "10.5px",
                          color: "#e8a628",
                          fontWeight: 700,
                        }}
                      >
                        ← Glisser →
                      </span>
                    </div>

                    <div
                      className="jouer-pts-rail"
                      role="listbox"
                      aria-label="Paliers de points de 80 à 170"
                    >
                      {QUICK_DEAL_PTS.map((val) => {
                        const isSelectedChip = parsedCurrentPts === val;
                        return (
                          <button
                            key={val}
                            type="button"
                            role="option"
                            aria-selected={isSelectedChip}
                            className="jouer-pts-chip"
                            data-active={String(isSelectedChip)}
                            onClick={() => {
                              setDealPointsInput(String(val));
                              setSpecialBid(null);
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
                        gap: "8px",
                        flexWrap: "wrap",
                      }}
                    >
                      <input
                        type="text"
                        inputMode="numeric"
                        className="jouer-input-soft tabular-nums"
                        style={{
                          maxWidth: "130px",
                          minHeight: "38px",
                          textAlign: "center",
                          fontSize: "18px",
                          fontWeight: 800,
                        }}
                        placeholder="Autre score..."
                        value={dealPointsInput}
                        onChange={(e) => {
                          setDealPointsInput(e.target.value);
                          setSpecialBid(null);
                          setDealError(null);
                        }}
                      />

                      <div className="jouer-tag-pills">
                        <button
                          type="button"
                          className="jouer-tag-pill"
                          data-active={String(specialBid === "capot")}
                          onClick={() => {
                            if (specialBid === "capot") {
                              setSpecialBid(null);
                            } else {
                              setSpecialBid("capot");
                              setDealPointsInput("250");
                              setDealError(null);
                            }
                          }}
                        >
                          Capot
                        </button>

                        <button
                          type="button"
                          className="jouer-tag-pill"
                          data-active={String(specialBid === "generale")}
                          onClick={() => {
                            if (specialBid === "generale") {
                              setSpecialBid(null);
                            } else {
                              setSpecialBid("generale");
                              setDealPointsInput("500");
                              setDealError(null);
                            }
                          }}
                        >
                          Générale
                        </button>

                        <button
                          type="button"
                          className="jouer-tag-pill"
                          data-active={String(dealMultiplier === "coinche")}
                          onClick={() => {
                            if (dealMultiplier === "coinche") {
                              setDealMultiplier("normal");
                            } else {
                              setDealMultiplier("coinche");
                            }
                            setDealError(null);
                          }}
                        >
                          Coinche ×2
                        </button>

                        <button
                          type="button"
                          className="jouer-tag-pill"
                          data-active={String(dealMultiplier === "surcoinche")}
                          onClick={() => {
                            if (dealMultiplier === "surcoinche") {
                              setDealMultiplier("normal");
                            } else {
                              setDealMultiplier("surcoinche");
                            }
                            setDealError(null);
                          }}
                        >
                          Surcoinche ×4
                        </button>
                      </div>
                    </div>

                    {/* BELOTE DEFENSIVE EN 1 CLIC + OPTIONS BELOTE SUR DONNE */}
                    <div
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: "6px",
                        paddingTop: "6px",
                        borderTop: "1px dashed rgba(255, 253, 248, 0.14)",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: "6px",
                          flexWrap: "wrap",
                        }}
                      >
                        <span
                          style={{
                            fontSize: "10.5px",
                            fontWeight: 800,
                            letterSpacing: "0.05em",
                            textTransform: "uppercase",
                            color: "#e8a628",
                          }}
                        >
                          Belote défensive en 1 clic (+20 direct)
                        </span>
                      </div>

                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns: "1fr 1fr",
                          gap: "6px",
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => handleQuickBeloteDirect("a")}
                          style={{
                            minHeight: "34px",
                            padding: "4px 8px",
                            borderRadius: "9px",
                            border: "1px solid rgba(232, 166, 40, 0.5)",
                            backgroundColor: "rgba(232, 166, 40, 0.14)",
                            color: "#f7f2e8",
                            fontSize: "12px",
                            fontWeight: 700,
                            cursor: "pointer",
                          }}
                        >
                          +20 Belote · {activeGame.teamA[0]}/{activeGame.teamA[1]}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleQuickBeloteDirect("b")}
                          style={{
                            minHeight: "34px",
                            padding: "4px 8px",
                            borderRadius: "9px",
                            border: "1px solid rgba(232, 166, 40, 0.5)",
                            backgroundColor: "rgba(232, 166, 40, 0.14)",
                            color: "#f7f2e8",
                            fontSize: "12px",
                            fontWeight: 700,
                            cursor: "pointer",
                          }}
                        >
                          +20 Belote · {activeGame.teamB[0]}/{activeGame.teamB[1]}
                        </button>
                      </div>

                      <div className="jouer-tag-pills">
                        <button
                          type="button"
                          className="jouer-tag-pill"
                          data-active={String(beloteMode === "defensive")}
                          onClick={() => {
                            if (beloteMode === "defensive") {
                              setBeloteMode("none");
                            } else {
                              setBeloteMode("defensive");
                            }
                          }}
                        >
                          +20 adv. avec cette donne
                        </button>

                        <button
                          type="button"
                          className="jouer-tag-pill"
                          data-active={String(beloteMode === "scoring")}
                          onClick={() => {
                            if (beloteMode === "scoring") {
                              setBeloteMode("none");
                            } else {
                              setBeloteMode("scoring");
                            }
                          }}
                        >
                          +20 preneur avec cette donne
                        </button>

                        <button
                          type="button"
                          className="jouer-tag-pill"
                          data-active={String(beloteMode === "taker_rule")}
                          onClick={() => {
                            if (beloteMode === "taker_rule") {
                              setBeloteMode("none");
                            } else {
                              setBeloteMode("taker_rule");
                            }
                          }}
                        >
                          Règle seuil −20 (≥100)
                        </button>
                      </div>
                      {beloteRuleHint !== null && (
                        <span
                          style={{
                            fontSize: "11px",
                            color: "#e8a628",
                            lineHeight: 1.3,
                          }}
                        >
                          {beloteRuleHint}
                        </span>
                      )}
                    </div>

                    {dealCalculationSummary !== null && (
                      <div
                        className="tabular-nums"
                        style={{
                          padding: "7px 10px",
                          borderRadius: "9px",
                          backgroundColor: "rgba(232, 166, 40, 0.14)",
                          border: "1px solid rgba(232, 166, 40, 0.35)",
                          fontSize: "12px",
                          fontWeight: 700,
                          color: "#f7f2e8",
                        }}
                      >
                        {dealCalculationSummary}
                      </div>
                    )}
                  </div>

                  {dealError !== null && (
                    <div className="banner banner-fail">{dealError}</div>
                  )}

                  {/* APERCU IMMEDIAT DU FUTUR SCORE JUSTE AU-DESSUS DU BOUTON VALIDER */}
                  {(hasValidBasePts || beloteMode === "defensive" || beloteMode === "scoring") && (() => {
                    let addA = 0;
                    let addB = 0;
                    if (scoringSide === "a") {
                      addA = previewScoringPts;
                      addB = previewOtherPts;
                      if (!hasValidBasePts && beloteMode === "scoring") {
                        addA = 20;
                      } else if (!hasValidBasePts && beloteMode === "defensive") {
                        addB = 20;
                      }
                    } else {
                      addB = previewScoringPts;
                      addA = previewOtherPts;
                      if (!hasValidBasePts && beloteMode === "scoring") {
                        addB = 20;
                      } else if (!hasValidBasePts && beloteMode === "defensive") {
                        addA = 20;
                      }
                    }
                    const projA = activeGame.scoreA + addA;
                    const projB = activeGame.scoreB + addB;
                    return (
                      <div
                        className="tabular-nums"
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          padding: "7px 11px",
                          borderRadius: "10px",
                          backgroundColor: "rgba(255, 253, 248, 0.08)",
                          border: "1px solid rgba(232, 166, 40, 0.4)",
                          fontSize: "12.5px",
                          fontWeight: 700,
                        }}
                      >
                        <span style={{ color: "#d5c7b8" }}>Score après validation :</span>
                        <span
                          className="font-display tabular-nums"
                          style={{ fontSize: "21px", fontWeight: 800, color: "#e8a628" }}
                        >
                          {projA} – {projB}
                        </span>
                      </div>
                    );
                  })()}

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
                        Annuler donne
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
                                triggerCasualMemeAndSound(
                                  "finish_win",
                                  `${activeGame.teamA[0]} & ${activeGame.teamA[1]} gagnent ${activeGame.scoreA} – ${activeGame.scoreB}`,
                                );
                              } else {
                                triggerCasualMemeAndSound(
                                  "finish_lose",
                                  `${activeGame.teamB[0]} & ${activeGame.teamB[1]} gagnent ${activeGame.scoreB} – ${activeGame.scoreA}`,
                                );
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
                  {activeGame.deals.map((d) => {
                    const tagLabel = formatDealSpecialTagLabel(d.specialTag);
                    const hasBothSides = d.pointsTeamA > 0 && d.pointsTeamB > 0;
                    return (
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
                        {tagLabel !== null && ` · ${tagLabel}`}
                        {hasBothSides && " · Belote déf."}
                      </span>
                    );
                  })}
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
                          if (isReportingThis && reportingDealNumber === null) {
                            setReportingGameId(null);
                            setReportingDealNumber(null);
                          } else {
                            setReportingGameId(g.id);
                            setReportingDealNumber(null);
                          }
                        }}
                      >
                        <AlertTriangleIcon size={12} />
                        <span>Signaler</span>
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

                  {/* ACCORDEON SUIVI DES DONNES + SIGNALEMENT PAR DONNE */}
                  {g.deals.length > 0 && (() => {
                    const isDealsOpen = expandedHistoryGameId === g.id;
                    let runningA = 0;
                    let runningB = 0;
                    return (
                      <div
                        style={{
                          borderTop: "1px dashed var(--border-subtle)",
                          paddingTop: "6px",
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            if (isDealsOpen) {
                              setExpandedHistoryGameId(null);
                            } else {
                              setExpandedHistoryGameId(g.id);
                            }
                          }}
                          style={{
                            width: "100%",
                            padding: "4px 2px",
                            border: "none",
                            background: "transparent",
                            color: "var(--ink-secondary)",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            fontSize: "12px",
                            fontWeight: 700,
                            cursor: "pointer",
                          }}
                        >
                          <span>
                            Suivi des donnes ({g.deals.length})
                          </span>
                          <span style={{ color: "var(--accent-terracotta)" }}>
                            {isDealsOpen && "▲ Masquer"}
                            {!isDealsOpen && "▼ Déplier"}
                          </span>
                        </button>

                        {isDealsOpen && (
                          <div
                            style={{
                              marginTop: "6px",
                              display: "flex",
                              flexDirection: "column",
                              gap: "5px",
                            }}
                          >
                            {g.deals.map((d) => {
                              runningA += d.pointsTeamA;
                              runningB += d.pointsTeamB;
                              const tagLabel = formatDealSpecialTagLabel(
                                d.specialTag,
                              );
                              const isReportedDeal =
                                isDisputed &&
                                g.disputeDealNumber === d.dealNumber;
                              let rowBg = "var(--bg-surface-alt)";
                              let rowBorder = "1px solid var(--border-subtle)";
                              if (isReportedDeal) {
                                rowBg = "rgba(200, 52, 43, 0.1)";
                                rowBorder = "1px solid #c8342b";
                              }
                              return (
                                <div
                                  key={d.id}
                                  className="tabular-nums"
                                  style={{
                                    display: "flex",
                                    alignItems: "center",
                                    justifyContent: "space-between",
                                    gap: "8px",
                                    flexWrap: "wrap",
                                    padding: "6px 9px",
                                    borderRadius: "8px",
                                    backgroundColor: rowBg,
                                    border: rowBorder,
                                    fontSize: "12px",
                                  }}
                                >
                                  <div
                                    style={{
                                      display: "flex",
                                      alignItems: "center",
                                      gap: "7px",
                                      flexWrap: "wrap",
                                    }}
                                  >
                                    <strong>Donne #{d.dealNumber}</strong>
                                    <span>
                                      +{d.pointsTeamA} / +{d.pointsTeamB}
                                    </span>
                                    <span style={{ color: "var(--ink-muted)" }}>
                                      (Cumul {runningA} – {runningB})
                                    </span>
                                    {tagLabel !== null && (
                                      <span
                                        className="badge badge-amber"
                                        style={{
                                          fontSize: "10px",
                                          padding: "1px 6px",
                                        }}
                                      >
                                        {tagLabel}
                                      </span>
                                    )}
                                  </div>

                                  <button
                                    type="button"
                                    className="btn btn-sm btn-ghost-danger"
                                    style={{
                                      minHeight: "24px",
                                      padding: "0 8px",
                                      borderRadius: "999px",
                                      fontSize: "11px",
                                    }}
                                    onClick={() => {
                                      setReportingGameId(g.id);
                                      setReportingDealNumber(d.dealNumber);
                                      setReportReason(
                                        "Erreur de points sur cette donne",
                                      );
                                    }}
                                  >
                                    Signaler donne #{d.dealNumber}
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })()}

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
                        {reportingDealNumber !== null &&
                          `Signaler la Donne #${reportingDealNumber} à l'Admin`}
                        {reportingDealNumber === null &&
                          "Signaler cette partie à l'Admin (triche, erreur de points ou sanction)"}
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
                        placeholder="Précision pour l'Admin (ex. qui a triché, score réel attendu)..."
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
                          onClick={() => {
                            setReportingGameId(null);
                            setReportingDealNumber(null);
                          }}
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

      {/* GROS FLASH IMMEDIAT DU NOUVEAU SCORE APRES VALIDATION */}
      {scoreFlash !== null && (
        <div
          className="jouer-score-flash"
          role="status"
          onClick={() => setScoreFlash(null)}
        >
          <div className="jouer-score-flash-card">
            <span
              className="font-display"
              style={{
                padding: "3px 12px",
                borderRadius: "999px",
                backgroundColor: "#e8a628",
                color: "#161210",
                fontSize: "14px",
                fontWeight: 800,
                textTransform: "uppercase",
              }}
            >
              {scoreFlash.deltaLabel}
            </span>
            <div
              className="font-display tabular-nums"
              style={{
                fontSize: "clamp(46px, 12vw, 62px)",
                fontWeight: 800,
                lineHeight: 1,
                color: "#fffdf8",
                letterSpacing: "0.02em",
              }}
            >
              {scoreFlash.scoreA} – {scoreFlash.scoreB}
            </div>
            <div
              style={{
                fontSize: "12.5px",
                color: "#d5c7b8",
                fontWeight: 600,
              }}
            >
              {scoreFlash.teamALabel} vs {scoreFlash.teamBLabel}
            </div>
          </div>
        </div>
      )}

      {/* POP-UP MEME VALIDE ADMIN (PARTIE LIBRE UNIQUEMENT, SKIPPABLE + OPT-OUT) */}
      <CasualMemePopup
        payload={activeMemePopup}
        onSkip={() => setActiveMemePopup(null)}
        onDisableForever={() => {
          writeCasualMemesEnabled(false);
          setCasualMemesEnabled(false);
          setActiveMemePopup(null);
        }}
      />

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
