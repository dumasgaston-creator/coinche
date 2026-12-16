"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  LIVE_SLIDES,
  buildDemoBracketMatches,
  buildSimulatedAnnouncementEvents,
} from "@/components/live/demo-data";
import {
  advanceDemoBracketMatch,
  detectNewlyCompletedMatches,
} from "@/components/live/bracket-motion";
import { animateLiveViewEnter } from "@/components/live/gsap-engine";
import { subscribeToLiveChannels } from "@/components/live/live-data-source";
import {
  readSoundEnabledPreference,
  writeSoundEnabledPreference,
} from "@/components/live/sound-engine";
import { LiveTopBar } from "@/components/live/LiveTopBar";
import { LivePopupOverlay } from "@/components/live/LivePopupOverlay";
import { MomentOverlay } from "@/components/live/moments/MomentOverlay";
import { preloadLiveMomentClips } from "@/components/live/moments/moment-clips";
import { useMomentDirector } from "@/components/live/moments/useMomentDirector";
import type {
  DemoFinalVariant,
  DemoRepechageVariant,
} from "@/components/live/moments/types";
import { PoolsView } from "@/components/live/PoolsView";
import { BestFourthsView } from "@/components/live/BestFourthsView";
import { ActiveTablesView } from "@/components/live/ActiveTablesView";
import { BracketView } from "@/components/live/BracketView";
import { PosterView } from "@/components/live/PosterView";
import type {
  LiveAnnouncementEvent,
  LiveBracketMatchView,
  LiveSlideDefinition,
  LiveSlideId,
  LiveTableMatchItem,
  LiveTournamentSnapshot,
  RealtimeConnectionMode,
} from "@/components/live/types";
import {
  findUnifiedTeam,
  formatOptionalTeamNickname,
  formatPlayersPrimaryName,
  type DerivedTournamentSummary,
  type UnifiedTournamentState,
} from "@/lib/tournament/live-store";
import { useTournamentStore } from "@/lib/tournament/use-tournament-store";
import { useMemeBankStore } from "@/lib/memes/use-meme-bank";
import type { TournamentStatus } from "@/types/database";

const SLIDE_DURATION_MS = 16000;
const POOL_WARMUP_FOCUS_MS = 20 * 60 * 1000;
const POOL_START_TIME_KEY = "coincheirb-pools-started-at";
const TICK_INTERVAL_MS = 100;
const MAX_SEEN_KEYS = 200;

/**
 * Determine dynamiquement la boucle de vues pertinentes sur le videoprojecteur /live :
 * - Avant 18h30 (`checkin` / `draft`) : Affiche uniquement
 * - En poules (< 20 min apres debut ET < 50% de matchs finis) : Tables en cours + Poules uniquement
 * - En poules (apres 20 min ou fin de poules proche) : Tables + Poules + Meilleurs 3es/4es
 * - En phase finale (8es / Quarts / Demies / Finale) : UNIQUEMENT Arbre final + Tables en cours (fini les poules !)
 * - Tournoi termine : Arbre final (Champions) + Affiche & Photo Vainqueurs.
 */
function resolveSmartRotationSlides(params: {
  tournamentStatus: TournamentStatus;
  hasRealKnockout: boolean;
  poolCompletionRatio: number;
  elapsedPoolMs: number;
  hasWildcardRace: boolean;
}): { slides: LiveSlideId[]; modeLabel: string } {
  if (
    params.tournamentStatus === "draft" ||
    params.tournamentStatus === "checkin"
  ) {
    return {
      slides: ["poster"],
      modeLabel: "Avant 18h30 · Affiche",
    };
  }

  if (params.tournamentStatus === "completed") {
    return {
      slides: ["bracket", "poster"],
      modeLabel: "Podium & Vainqueurs",
    };
  }

  if (
    params.hasRealKnockout ||
    params.tournamentStatus === "round_of_16" ||
    params.tournamentStatus === "quarterfinals" ||
    params.tournamentStatus === "semifinals" ||
    params.tournamentStatus === "final"
  ) {
    return {
      slides: ["bracket", "tables"],
      modeLabel: "Phase finale · Arbre & Tables",
    };
  }

  // Phase de poules : 20 premieres minutes = focus Tables + Poules uniquement
  if (
    params.elapsedPoolMs < POOL_WARMUP_FOCUS_MS &&
    params.poolCompletionRatio < 0.5
  ) {
    return {
      slides: ["tables", "pools"],
      modeLabel: "Début poules (20 min) · Tables & Poules",
    };
  }

  if (params.hasWildcardRace) {
    return {
      slides: ["tables", "pools", "best_fourths"],
      modeLabel: "Fin de poules · Tables, Poules & Repêchage",
    };
  }

  return {
    slides: ["tables", "pools"],
    modeLabel: "Poules · Tables & Classement",
  };
}

function findSlideById(id: LiveSlideId): LiveSlideDefinition {
  for (const slide of LIVE_SLIDES) {
    if (slide.id === id) {
      return slide;
    }
  }
  return LIVE_SLIDES[0] as LiveSlideDefinition;
}

function formatStatusPhaseLabel(
  status: TournamentStatus,
  startsAtLabel: string,
): string {
  if (status === "checkin") {
    return `Check-in en cours · Départ ${startsAtLabel}`;
  }
  if (status === "pools") {
    return "Phase de poules en cours";
  }
  if (status === "round_of_16") {
    return "Huitièmes de finale · 500 pts";
  }
  if (status === "quarterfinals") {
    return "Quarts de finale · 600 pts";
  }
  if (status === "semifinals") {
    return "Demi-finales · 700 pts";
  }
  if (status === "final") {
    return "Finale · 1000 pts";
  }
  if (status === "completed") {
    return "Tournoi terminé · Podium officiel";
  }
  return "Préparation du tournoi";
}

function buildLiveSnapshotFromUnifiedStore(
  state: UnifiedTournamentState,
  summary: DerivedTournamentSummary,
): LiveTournamentSnapshot {
  const teamDisplayById: LiveTournamentSnapshot["teamDisplayById"] = {};
  for (const team of state.teams) {
    teamDisplayById[team.id] = {
      players: formatPlayersPrimaryName(team.player1Name, team.player2Name),
      nickname: formatOptionalTeamNickname(
        team.teamName,
        team.player1Name,
        team.player2Name,
      ),
    };
  }

  let wildcardCandidates: LiveTournamentSnapshot["wildcardCandidates"] = [];
  let wildcardSlotsAvailable = 1;
  let wildcardRank: number | null = 4;
  let directTopRank = 3;
  if (summary.qualification !== null) {
    wildcardCandidates = summary.qualification.wildcardCandidatesRanked;
    wildcardRank = summary.qualification.wildcardRank;
    const directTeams = summary.qualification.qualifiedTeams.filter(
      (q) => q.qualificationReason === "direct_top_n",
    );
    wildcardSlotsAvailable = Math.max(
      0,
      summary.qualification.format.qualifierCount - directTeams.length,
    );
    let maxDirectRank = 0;
    for (const dt of directTeams) {
      if (dt.poolRank > maxDirectRank) {
        maxDirectRank = dt.poolRank;
      }
    }
    if (maxDirectRank > 0) {
      directTopRank = maxDirectRank;
    }
  }

  const totalActiveTeams = state.teams.filter(
    (t) => t.checkedIn && !t.isForfeit,
  ).length;

  const prioritizedMatches = [...state.matches]
    .filter((m) => m.tableNumber !== null && m.status !== "bye")
    .sort((a, b) => {
      let rankA = 1;
      if (a.status === "in_progress") {
        rankA = 0;
      } else if (a.status === "completed") {
        rankA = 2;
      }
      let rankB = 1;
      if (b.status === "in_progress") {
        rankB = 0;
      } else if (b.status === "completed") {
        rankB = 2;
      }
      if (rankA !== rankB) {
        return rankA - rankB;
      }
      return (a.tableNumber ?? 99) - (b.tableNumber ?? 99);
    })
    .slice(0, 12);

  const activeMatches: LiveTableMatchItem[] = [];
  for (const m of prioritizedMatches) {
    const teamA = findUnifiedTeam(state.teams, m.teamAId);
    const teamB = findUnifiedTeam(state.teams, m.teamBId);
    if (teamA === null || teamB === null || m.tableNumber === null) {
      continue;
    }

    let phaseLabel = `Poules · Tour ${m.roundNumber}`;
    if (m.phase === "pool" && m.poolLabel !== null) {
      phaseLabel = `${m.poolLabel} · Tour ${m.roundNumber}`;
    } else if (m.phase === "round_of_16") {
      phaseLabel = "Huitième · 500 pts";
    } else if (m.phase === "quarterfinals") {
      phaseLabel = "Quart · 600 pts";
    } else if (m.phase === "semifinals") {
      phaseLabel = "Demi-finale · 700 pts";
    } else if (m.phase === "final") {
      phaseLabel = "Finale · 1000 pts";
    }

    let tone: LiveTableMatchItem["recentAnnouncementTone"] = "neutral";
    let note = m.highlightNote;
    if (
      note === null &&
      m.phase === "pool" &&
      m.dealsPlayed >= state.tournament.dealsPerPoolMatch &&
      m.scoreTeamA === m.scoreTeamB &&
      m.status === "in_progress"
    ) {
      note = "Égalité · 6e donne décisive";
      tone = "amber";
    } else if (note !== null) {
      if (note.includes("Passé")) {
        tone = "pass";
      } else if (note.includes("Chuté")) {
        tone = "fail";
      } else {
        tone = "amber";
      }
    }

    activeMatches.push({
      id: m.id,
      tableNumber: m.tableNumber,
      phase: m.phase,
      phaseLabel,
      roundNumber: m.roundNumber,
      teamAId: teamA.id,
      teamAName: teamA.teamName,
      teamAPlayers: formatPlayersPrimaryName(teamA.player1Name, teamA.player2Name),
      teamANickname: formatOptionalTeamNickname(
        teamA.teamName,
        teamA.player1Name,
        teamA.player2Name,
      ),
      teamBId: teamB.id,
      teamBName: teamB.teamName,
      teamBPlayers: formatPlayersPrimaryName(teamB.player1Name, teamB.player2Name),
      teamBNickname: formatOptionalTeamNickname(
        teamB.teamName,
        teamB.player1Name,
        teamB.player2Name,
      ),
      scoreTeamA: m.scoreTeamA,
      scoreTeamB: m.scoreTeamB,
      dealsPlayed: m.dealsPlayed,
      maxDeals: m.maxDeals,
      targetScore: m.targetScore,
      status: m.status,
      recentAnnouncement: note,
      recentAnnouncementTone: tone,
    });
  }

  const bracketMatches: LiveBracketMatchView[] = summary.knockoutMatches.map(
    (km) => {
      let nodeStatus: "pending" | "bye" = "pending";
      if (km.status === "bye") {
        nodeStatus = "bye";
      }
      return {
        node: {
          tempId: km.id,
          phase: km.phase,
          roundNumber: km.roundNumber,
          bracketSlot: km.slot,
          tableNumber: km.tableNumber,
          targetScore: km.targetScore,
          teamAId: km.teamAId,
          teamBId: km.teamBId,
          seedA: km.seedA,
          seedB: km.seedB,
          status: nodeStatus,
          winnerTeamId: km.winnerTeamId,
          nextMatchTempId: km.nextMatchId,
          nextMatchSlot: km.nextMatchSlot,
        },
        teamAName: km.teamAName,
        teamAPlayers: km.teamAPlayers,
        teamANickname: km.teamANickname,
        teamBName: km.teamBName,
        teamBPlayers: km.teamBPlayers,
        teamBNickname: km.teamBNickname,
        scoreTeamA: km.scoreTeamA,
        scoreTeamB: km.scoreTeamB,
        status: km.status,
        winnerTeamId: km.winnerTeamId,
      };
    },
  );

  return {
    tournamentId: state.tournament.id,
    tournamentTitle: state.tournament.title,
    tournamentStatus: state.tournament.status,
    phaseLabel: formatStatusPhaseLabel(
      state.tournament.status,
      state.tournament.startsAtLabel,
    ),
    startTimeLabel: `1er tour à ${state.tournament.startsAtLabel}`,
    posterUrl: state.tournament.posterUrl,
    posterComment: state.tournament.posterComment,
    winnerPhotoUrl:
      state.tournament.winnerPhotoUrl ?? "/assets/vainqueurs/vainqueur-01.jpg",
    winnerPhotoCaption:
      state.tournament.winnerPhotoCaption ?? "Derniers vainqueurs · Coinch'Eirb",
    dealsPerPoolMatch: state.tournament.dealsPerPoolMatch,
    roundOf16Threshold: state.tournament.roundOf16Threshold,
    poolStandings: summary.poolStandings,
    wildcardCandidates,
    wildcardSlotsAvailable,
    wildcardRank,
    directTopRank,
    totalActiveTeams,
    qualifiedLookup: summary.qualifiedLookup,
    activeMatches,
    bracketMatches,
    teamDisplayById,
  };
}

/**
 * Orchestrateur principal de la vue Videoprojecteur (/live).
 * - Relie en direct au store temps reel unifie (`/ma-table`, `/admin`, `/classement`)
 * - Ecoute Supabase Realtime + BroadcastChannel("coincheirb-live") + storage
 * - File d'attente FIFO stricte pour les pop-ups GSAP (~4.5s chacun)
 */
export function LiveProjectorApp() {
  const {
    state: storeState,
    summary: storeSummary,
    syncMode,
  } = useTournamentStore();
  // Hydrate la banque complete des memes approuves pour tous les pop-ups /live
  useMemeBankStore();
  const [supabaseSnapshot, setSupabaseSnapshot] =
    useState<LiveTournamentSnapshot | null>(null);
  const [connectionMode, setConnectionMode] =
    useState<RealtimeConnectionMode>("demo");
  const [activeSlideId, setActiveSlideId] = useState<LiveSlideId>("tables");
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [poolStartedAtMs, setPoolStartedAtMs] = useState<number>(() =>
    Date.now(),
  );

  useEffect(() => {
    try {
      const savedStart = window.localStorage.getItem(POOL_START_TIME_KEY);
      if (savedStart !== null) {
        const parsed = Number.parseInt(savedStart, 10);
        if (Number.isFinite(parsed) && parsed > 0) {
          setPoolStartedAtMs(parsed);
        }
      } else {
        const now = Date.now();
        window.localStorage.setItem(POOL_START_TIME_KEY, String(now));
        setPoolStartedAtMs(now);
      }
    } catch {
      // Ignore
    }
  }, []);

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const vue = params.get("vue");
      if (
        vue === "pools" ||
        vue === "best_fourths" ||
        vue === "tables" ||
        vue === "bracket" ||
        vue === "poster"
      ) {
        setActiveSlideId(vue);
      }
    } catch {
      // Ignore
    }
  }, []);
  const [elapsedMs, setElapsedMs] = useState<number>(0);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(false);
  const [fullscreenNotice, setFullscreenNotice] = useState<string | null>(null);

  useEffect(() => {
    setSoundEnabled(readSoundEnabledPreference());
  }, []);

  const handleToggleSound = useCallback(() => {
    setSoundEnabled((prev) => {
      const next = !prev;
      writeSoundEnabledPreference(next);
      return next;
    });
  }, []);

  const [popupQueue, setPopupQueue] = useState<LiveAnnouncementEvent[]>([]);
  const [activePopup, setActivePopup] =
    useState<LiveAnnouncementEvent | null>(null);
  const [repechageTeamIds, setRepechageTeamIds] = useState<string[]>([
    "demo-4e-d",
  ]);
  const [bracketFocusPhase, setBracketFocusPhase] = useState<
    "semifinals" | "final" | null
  >(null);
  const [demoBracketMatches, setDemoBracketMatches] = useState<
    LiveBracketMatchView[]
  >(() => buildDemoBracketMatches());

  const rootRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const seenQueueKeysRef = useRef<string[]>([]);
  const simScenarioIdxRef = useRef<number>(0);
  const simCounterRef = useRef<number>(0);
  const simTimeoutsRef = useRef<number[]>([]);

  const storeSnapshot = useMemo(
    () => buildLiveSnapshotFromUnifiedStore(storeState, storeSummary),
    [storeState, storeSummary],
  );

  let snapshot = storeSnapshot;
  if (
    storeState.teams.length === 0 &&
    connectionMode === "supabase" &&
    supabaseSnapshot !== null &&
    (supabaseSnapshot.totalActiveTeams ?? 0) > 0
  ) {
    snapshot = supabaseSnapshot;
  }

  const poolCompletionRatio = useMemo(() => {
    const poolMatches = storeState.matches.filter((m) => m.phase === "pool");
    if (poolMatches.length === 0) {
      return 0;
    }
    const finishedCount = poolMatches.filter(
      (m) => m.status === "completed" || m.status === "forfeit",
    ).length;
    return finishedCount / poolMatches.length;
  }, [storeState.matches]);

  const momentDirector = useMomentDirector({
    tournamentId: snapshot.tournamentId,
    tournamentStatus: snapshot.tournamentStatus,
    poolCompletionRatio,
    hasWildcardCandidates: snapshot.wildcardCandidates.length > 0,
    hasActivePopup: activePopup !== null,
    isPaused,
  });

  // Precharge les clips video /live disponibles des l'ouverture du projecteur
  useEffect(() => {
    return preloadLiveMomentClips();
  }, []);

  // Support URL ?moment=repechage&demo=tie|4es|3es ou ?moment=bracket pour test rapide
  const urlMomentTriggeredRef = useRef<boolean>(false);
  useEffect(() => {
    if (urlMomentTriggeredRef.current) {
      return;
    }
    try {
      const params = new URLSearchParams(window.location.search);
      const momentParam = params.get("moment");
      if (momentParam === "repechage" || momentParam === "M2_repechage") {
        urlMomentTriggeredRef.current = true;
        const demoParam = params.get("demo");
        let demoVariant: DemoRepechageVariant | undefined;
        if (
          demoParam === "4es" ||
          demoParam === "3es" ||
          demoParam === "tie"
        ) {
          demoVariant = demoParam;
        }
        momentDirector.triggerMoment("M2_repechage", {
          source: "demo",
          forceReplay: true,
          demoVariant,
        });
      } else if (
        momentParam === "bracket" ||
        momentParam === "M3_bracket_deal"
      ) {
        urlMomentTriggeredRef.current = true;
        setActiveSlideId("bracket");
        setElapsedMs(0);
        momentDirector.triggerMoment("M3_bracket_deal", {
          source: "demo",
          forceReplay: true,
          repechageTeamIds: ["demo-4e-d"],
        });
      } else if (momentParam === "verdict" || momentParam === "M1_verdict") {
        urlMomentTriggeredRef.current = true;
        momentDirector.triggerMoment("M1_verdict", {
          source: "demo",
          forceReplay: true,
        });
      } else if (
        momentParam === "semifinals" ||
        momentParam === "demies" ||
        momentParam === "M4_semifinals"
      ) {
        urlMomentTriggeredRef.current = true;
        momentDirector.triggerMoment("M4_semifinals", {
          source: "demo",
          forceReplay: true,
        });
      } else if (
        momentParam === "final" ||
        momentParam === "finale" ||
        momentParam === "M5_final"
      ) {
        urlMomentTriggeredRef.current = true;
        const modeParam = params.get("mode");
        let finalVariant: DemoFinalVariant = "champion";
        if (modeParam === "intro") {
          finalVariant = "intro";
        }
        momentDirector.triggerMoment("M5_final", {
          source: "demo",
          forceReplay: true,
          demoFinalVariant: finalVariant,
        });
      }
    } catch {
      // Ignore
    }
  }, [momentDirector]);

  // Detection automatique des fins de matchs phase finale -> file FIFO MomentDirector
  const prevRealBracketRef = useRef<LiveBracketMatchView[]>(
    snapshot.bracketMatches,
  );
  useEffect(() => {
    const newlyDone = detectNewlyCompletedMatches(
      prevRealBracketRef.current,
      snapshot.bracketMatches,
    );
    prevRealBracketRef.current = snapshot.bracketMatches;

    for (const adv of newlyDone) {
      momentDirector.triggerMoment("M3_match_advance", {
        source: "auto",
        dedupeKey: `auto:M3_match_advance:${snapshot.tournamentId}:${adv.matchId}`,
        forceReplay: false,
        bracketAdvance: adv,
      });
    }
  }, [snapshot.bracketMatches, snapshot.tournamentId, momentDirector]);

  // Bascule automatiquement sur l'arbre quand un moment M3 prend la main
  const activeMomentId = momentDirector.activeMoment?.momentId ?? null;
  useEffect(() => {
    if (
      activeMomentId === "M3_bracket_deal" ||
      activeMomentId === "M3_repechage_route" ||
      activeMomentId === "M3_match_advance"
    ) {
      setActiveSlideId("bracket");
      setElapsedMs(0);
    }
  }, [activeMomentId]);

  const enqueueAnnouncement = useCallback((event: LiveAnnouncementEvent) => {
    if (seenQueueKeysRef.current.includes(event.queueKey)) {
      return;
    }
    seenQueueKeysRef.current.push(event.queueKey);
    if (seenQueueKeysRef.current.length > MAX_SEEN_KEYS) {
      seenQueueKeysRef.current.shift();
    }

    setPopupQueue((prev) => [...prev, event]);
  }, []);

  // Priorite stricte : moment > pop-up > rotation
  useEffect(() => {
    if (
      momentDirector.shouldPausePopups ||
      activePopup !== null ||
      popupQueue.length === 0
    ) {
      return;
    }
    const nextEvent = popupQueue[0];
    if (nextEvent === undefined) {
      return;
    }
    setActivePopup(nextEvent);
    setPopupQueue((prev) => prev.slice(1));
  }, [momentDirector.shouldPausePopups, activePopup, popupQueue]);

  const handlePopupComplete = useCallback(() => {
    setActivePopup(null);
  }, []);

  useEffect(() => {
    const unsubscribe = subscribeToLiveChannels({
      onAnnouncement: enqueueAnnouncement,
      onSnapshotUpdate: (freshSnapshot) => {
        setSupabaseSnapshot(freshSnapshot);
      },
      onConnectionModeChange: (mode) => {
        setConnectionMode(mode);
      },
    });

    return () => {
      unsubscribe();
      for (const timerId of simTimeoutsRef.current) {
        window.clearTimeout(timerId);
      }
      simTimeoutsRef.current = [];
    };
  }, [enqueueAnnouncement]);

  useEffect(() => {
    if (activeSlideId === "bracket") {
      return;
    }
    const tl = animateLiveViewEnter(stageRef.current);
    return () => {
      tl.kill();
    };
  }, [activeSlideId]);

  const rotationConfig = useMemo(() => {
    return resolveSmartRotationSlides({
      tournamentStatus: snapshot.tournamentStatus,
      hasRealKnockout: storeSummary.hasRealKnockoutBracket,
      poolCompletionRatio,
      elapsedPoolMs: Math.max(0, Date.now() - poolStartedAtMs),
      hasWildcardRace: snapshot.wildcardCandidates.length > 0,
    });
  }, [
    snapshot.tournamentStatus,
    snapshot.wildcardCandidates.length,
    poolCompletionRatio,
    storeSummary.hasRealKnockoutBracket,
    poolStartedAtMs,
  ]);

  const prevTournamentStatusRef = useRef<TournamentStatus>(
    snapshot.tournamentStatus,
  );

  // Bascule automatiquement vers la vue pertinente uniquement quand la phase du tournoi change
  useEffect(() => {
    if (prevTournamentStatusRef.current !== snapshot.tournamentStatus) {
      prevTournamentStatusRef.current = snapshot.tournamentStatus;
      const firstRelevant = rotationConfig.slides[0];
      if (firstRelevant !== undefined) {
        setActiveSlideId(firstRelevant);
        setElapsedMs(0);
      }
    }
  }, [snapshot.tournamentStatus, rotationConfig.slides]);

  const stepAutoRotationSlide = useCallback(() => {
    const allowed = rotationConfig.slides;
    setActiveSlideId((currentId) => {
      const currentIdx = allowed.indexOf(currentId);
      if (currentIdx === -1) {
        return allowed[0] ?? "tables";
      }
      const nextIdx = (currentIdx + 1) % allowed.length;
      return allowed[nextIdx] ?? allowed[0] ?? "tables";
    });
    setElapsedMs(0);
  }, [rotationConfig.slides]);

  const stepSlide = useCallback((direction: -1 | 1) => {
    const allIds = LIVE_SLIDES.map((s) => s.id);
    setActiveSlideId((currentId) => {
      const currentIdx = allIds.indexOf(currentId);
      if (currentIdx === -1) {
        return allIds[0] ?? "tables";
      }
      const nextIdx = (currentIdx + direction + allIds.length) % allIds.length;
      return allIds[nextIdx] ?? allIds[0] ?? "tables";
    });
    setElapsedMs(0);
  }, []);

  useEffect(() => {
    if (momentDirector.shouldPauseRotation) {
      return;
    }

    const timerId = window.setInterval(() => {
      setElapsedMs((prev) => {
        const next = prev + TICK_INTERVAL_MS;
        if (next >= SLIDE_DURATION_MS) {
          stepAutoRotationSlide();
          return 0;
        }
        return next;
      });
    }, TICK_INTERVAL_MS);

    return () => {
      window.clearInterval(timerId);
    };
  }, [momentDirector.shouldPauseRotation, stepAutoRotationSlide]);

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(document.fullscreenElement !== null);
      if (document.fullscreenElement !== null) {
        setFullscreenNotice(null);
      }
    };
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    return () => {
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
    };
  }, []);

  const handleToggleFullscreen = useCallback(() => {
    if (typeof document === "undefined") {
      return;
    }
    setFullscreenNotice(null);

    if (document.fullscreenElement !== null) {
      void document.exitFullscreen().catch(() => {
        setFullscreenNotice(null);
      });
      return;
    }

    const docEl = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void>;
    };

    if (typeof docEl.requestFullscreen === "function") {
      docEl.requestFullscreen().catch(() => {
        setFullscreenNotice(
          "Plein écran bloqué par ce cadre navigateur : ouvrez /live dans un onglet dédié ou appuyez sur F11.",
        );
      });
      return;
    }

    if (typeof docEl.webkitRequestFullscreen === "function") {
      void docEl.webkitRequestFullscreen();
      return;
    }

    setFullscreenNotice(
      "Appuyez sur F11 (Windows/Linux) ou Ctrl+Cmd+F (Mac) pour activer le plein écran.",
    );
  }, []);

  const handleSelectSlide = useCallback((slideId: LiveSlideId) => {
    setActiveSlideId(slideId);
    setElapsedMs(0);
  }, []);

  const handleTogglePause = useCallback(() => {
    setIsPaused((prev) => !prev);
  }, []);

  const handleTriggerVerdictMoment = useCallback(() => {
    momentDirector.triggerMoment("M1_verdict", {
      source: "admin",
      forceReplay: true,
    });
  }, [momentDirector]);

  const handleTriggerRepechageMoment = useCallback(() => {
    momentDirector.triggerMoment("M2_repechage", {
      source: "admin",
      forceReplay: true,
    });
  }, [momentDirector]);

  const handleTriggerSemifinalsMoment = useCallback(() => {
    momentDirector.triggerMoment("M4_semifinals", {
      source: "admin",
      forceReplay: true,
    });
  }, [momentDirector]);

  const handleTriggerFinalMoment = useCallback(
    (mode?: DemoFinalVariant) => {
      momentDirector.triggerMoment("M5_final", {
        source: "admin",
        forceReplay: true,
        demoFinalVariant: mode,
      });
    },
    [momentDirector],
  );

  const handleSelectFinalVariant = useCallback(
    (variant: DemoFinalVariant) => {
      momentDirector.completeActiveMoment();
      momentDirector.triggerMoment("M5_final", {
        source: "demo",
        forceReplay: true,
        demoFinalVariant: variant,
      });
    },
    [momentDirector],
  );

  const handleTriggerBracketDeal = useCallback(() => {
    setActiveSlideId("bracket");
    setElapsedMs(0);
    momentDirector.triggerMoment("M3_bracket_deal", {
      source: "admin",
      forceReplay: true,
      repechageTeamIds,
    });
  }, [momentDirector, repechageTeamIds]);

  const handleTriggerRepechageRoute = useCallback(() => {
    setActiveSlideId("bracket");
    setElapsedMs(0);
    momentDirector.triggerMoment("M3_repechage_route", {
      source: "admin",
      forceReplay: true,
      repechageTeamIds,
    });
  }, [momentDirector, repechageTeamIds]);

  const isDemoBracket = snapshot.bracketMatches.length === 0;
  let effectiveBracketMatches = snapshot.bracketMatches;
  if (isDemoBracket) {
    effectiveBracketMatches = demoBracketMatches;
  }

  const handleSimulateMatchFinish = useCallback(() => {
    setActiveSlideId("bracket");
    setElapsedMs(0);
    if (isDemoBracket) {
      const result = advanceDemoBracketMatch(demoBracketMatches);
      if (result.advance !== null) {
        setDemoBracketMatches(result.nextMatches);
        momentDirector.triggerMoment("M3_match_advance", {
          source: "demo",
          forceReplay: true,
          bracketAdvance: result.advance,
        });
      }
      return;
    }

    // Sur un vrai arbre, rejoue le dernier match valide
    const lastDone = [...snapshot.bracketMatches]
      .reverse()
      .find(
        (m) =>
          (m.status === "completed" || m.status === "forfeit") &&
          m.winnerTeamId !== null,
      );
    if (lastDone !== undefined && lastDone.winnerTeamId !== null) {
      let winnerName = lastDone.teamAPlayers ?? lastDone.teamAName;
      let winnerNickname = lastDone.teamANickname ?? null;
      let loserName = lastDone.teamBPlayers ?? lastDone.teamBName;
      let scoreLabel = `${lastDone.scoreTeamA} – ${lastDone.scoreTeamB}`;
      if (lastDone.winnerTeamId === lastDone.node.teamBId) {
        winnerName = lastDone.teamBPlayers ?? lastDone.teamBName;
        winnerNickname = lastDone.teamBNickname ?? null;
        loserName = lastDone.teamAPlayers ?? lastDone.teamAName;
        scoreLabel = `${lastDone.scoreTeamB} – ${lastDone.scoreTeamA}`;
      }
      momentDirector.triggerMoment("M3_match_advance", {
        source: "admin",
        forceReplay: true,
        bracketAdvance: {
          matchId: lastDone.node.tempId,
          winnerTeamId: lastDone.winnerTeamId,
          winnerName,
          winnerNickname,
          loserName,
          scoreLabel,
          nextMatchId: lastDone.node.nextMatchTempId,
          nextMatchSlot: lastDone.node.nextMatchSlot,
        },
      });
    }
  }, [isDemoBracket, demoBracketMatches, snapshot.bracketMatches, momentDirector]);

  const handleSimulateBurstFinish = useCallback(() => {
    if (!isDemoBracket) {
      return;
    }
    setActiveSlideId("bracket");
    setElapsedMs(0);
    const first = advanceDemoBracketMatch(demoBracketMatches);
    const second = advanceDemoBracketMatch(first.nextMatches);
    setDemoBracketMatches(second.nextMatches);

    if (first.advance !== null) {
      momentDirector.triggerMoment("M3_match_advance", {
        source: "demo",
        forceReplay: true,
        bracketAdvance: first.advance,
      });
    }
    if (second.advance !== null) {
      momentDirector.triggerMoment("M3_match_advance", {
        source: "demo",
        forceReplay: true,
        bracketAdvance: second.advance,
      });
    }
  }, [isDemoBracket, demoBracketMatches, momentDirector]);

  const handleResetDemoBracket = useCallback(() => {
    setDemoBracketMatches(buildDemoBracketMatches());
  }, []);

  const handleSelectRepechageDemoVariant = useCallback(
    (variant: DemoRepechageVariant) => {
      momentDirector.completeActiveMoment();
      momentDirector.triggerMoment("M2_repechage", {
        source: "demo",
        forceReplay: true,
        demoVariant: variant,
      });
    },
    [momentDirector],
  );

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      if (event.key === "v" || event.key === "V") {
        event.preventDefault();
        handleTriggerVerdictMoment();
        return;
      }
      if (event.key === "r" || event.key === "R") {
        event.preventDefault();
        handleTriggerRepechageMoment();
        return;
      }
      if (event.key === "b" || event.key === "B") {
        event.preventDefault();
        handleTriggerBracketDeal();
        return;
      }
      if (event.key === "w" || event.key === "W") {
        event.preventDefault();
        handleTriggerRepechageRoute();
        return;
      }
      if (event.key === "m" || event.key === "M") {
        event.preventDefault();
        handleSimulateMatchFinish();
        return;
      }
      if (event.key === "d" || event.key === "D") {
        event.preventDefault();
        handleTriggerSemifinalsMoment();
        return;
      }
      if (event.key === "f" || event.key === "F") {
        event.preventDefault();
        handleTriggerFinalMoment();
        return;
      }
      if (event.key === " ") {
        event.preventDefault();
        handleTogglePause();
        return;
      }
      if (event.key === "ArrowRight") {
        event.preventDefault();
        stepSlide(1);
        return;
      }
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        stepSlide(-1);
        return;
      }
      if (event.key === "1") {
        handleSelectSlide("pools");
      } else if (event.key === "2") {
        handleSelectSlide("best_fourths");
      } else if (event.key === "3") {
        handleSelectSlide("tables");
      } else if (event.key === "4") {
        handleSelectSlide("bracket");
      } else if (event.key === "5") {
        handleSelectSlide("poster");
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [
    handleSelectSlide,
    handleTogglePause,
    handleTriggerVerdictMoment,
    handleTriggerRepechageMoment,
    handleTriggerBracketDeal,
    handleTriggerRepechageRoute,
    handleSimulateMatchFinish,
    handleTriggerSemifinalsMoment,
    handleTriggerFinalMoment,
    stepSlide,
  ]);

  const handleTriggerFirstDealPopup = useCallback(() => {
    const id = `first-deal-${Date.now()}`;
    enqueueAnnouncement({
      queueKey: `${id}:announced:first_deal`,
      id,
      tableNumber: 1,
      teamName: "Toutes les tables",
      opponentName: null,
      announcementType: "coinche",
      phase: "announced",
      pointsAwarded: null,
      contractNote: "Bon tournoi Coinch'Eirb !",
      createdAt: new Date().toISOString(),
      specialKind: "first_deal",
      customHeadline: "PREMIÈRE DONNE !",
      customBadge: "COUP D'ENVOI · COINCH'EIRB",
    });
  }, [enqueueAnnouncement]);

  const handleSimulateAnnouncement = useCallback(() => {
    const idx = simScenarioIdxRef.current;
    const counter = simCounterRef.current;
    simScenarioIdxRef.current += 1;
    simCounterRef.current += 1;

    if (idx % 3 === 2) {
      const elimId = `sim-elim-${Date.now()}-${counter}`;
      enqueueAnnouncement({
        queueKey: `${elimId}:failed:elimination`,
        id: elimId,
        tableNumber: 2,
        teamName: "Chahe / Antonin",
        opponentName: "Angèle / Kamila",
        announcementType: "coinche",
        phase: "failed",
        pointsAwarded: 500,
        contractNote: "Sortis 380 – 520 en Huitième",
        createdAt: new Date().toISOString(),
        specialKind: "elimination",
        customHeadline: "CAPRI-SEUM !",
        customBadge: "ÉLIMINÉS EN HUITIÈME (500 PTS)",
      });
      return;
    }

    const pair = buildSimulatedAnnouncementEvents(idx, counter);
    enqueueAnnouncement(pair.announcedEvent);

    const verdictTimer = window.setTimeout(() => {
      enqueueAnnouncement(pair.verdictEvent);
    }, 2400);
    simTimeoutsRef.current.push(verdictTimer);
  }, [enqueueAnnouncement]);

  const currentSlide = findSlideById(activeSlideId);
  let dynamicSlideTitle = currentSlide.title;
  let dynamicSlideSubtitle = currentSlide.subtitle;
  const activeRankNum = snapshot.wildcardRank ?? 4;
  const activeDirectTop = snapshot.directTopRank ?? 3;
  const totalTeamsCount = snapshot.totalActiveTeams ?? 20;

  if (activeSlideId === "pools") {
    let wildcardPiece = "";
    if (snapshot.wildcardSlotsAvailable > 0 && snapshot.wildcardRank !== null) {
      if (snapshot.wildcardSlotsAvailable === 1) {
        wildcardPiece = ` + 1 meilleur ${activeRankNum}e`;
      } else {
        wildcardPiece = ` + ${snapshot.wildcardSlotsAvailable} meilleurs ${activeRankNum}es`;
      }
    }
    dynamicSlideSubtitle = `${totalTeamsCount} équipes · ${snapshot.poolStandings.length} poules · Top ${activeDirectTop}${wildcardPiece} qualifiés`;
  } else if (activeSlideId === "best_fourths") {
    dynamicSlideTitle = `Course aux meilleurs ${activeRankNum}es`;
    let ticketWord = "billet qualificatif";
    if (snapshot.wildcardSlotsAvailable > 1) {
      ticketWord = "billets qualificatifs";
    }
    dynamicSlideSubtitle = `${snapshot.wildcardSlotsAvailable} ${ticketWord} · Départage par points marqués puis force de la poule`;
  }
  const progressPercent = Math.min(
    100,
    Math.round((elapsedMs / SLIDE_DURATION_MS) * 100),
  );

  let rotationStateText = `${rotationConfig.modeLabel} · 16s`;
  if (momentDirector.directorLayer === "moment") {
    if (activeMomentId === "M1_verdict") {
      rotationStateText = "Moment en direct · Verdict des poules";
    } else if (activeMomentId === "M3_bracket_deal") {
      rotationStateText = "Moment en direct · Distribution de l'arbre";
    } else if (activeMomentId === "M3_repechage_route") {
      rotationStateText = "Moment en direct · Route du repêché";
    } else if (activeMomentId === "M3_match_advance") {
      rotationStateText = "Moment en direct · Avancement vainqueur";
    } else if (activeMomentId === "M4_semifinals") {
      rotationStateText = "Moment en direct · Demi-finales";
    } else if (activeMomentId === "M5_final") {
      rotationStateText = "Moment en direct · Grande Finale";
    } else {
      rotationStateText = "Moment en direct · Repêchage";
    }
  } else if (momentDirector.directorLayer === "popup") {
    rotationStateText = "Pop-up en direct";
  } else if (isPaused) {
    rotationStateText = `En pause · ${rotationConfig.modeLabel}`;
  }

  let effectiveConnectionMode: RealtimeConnectionMode = connectionMode;
  if (syncMode === "supabase") {
    effectiveConnectionMode = "supabase";
  }

  let burstFinishHandler: (() => void) | undefined;
  if (isDemoBracket) {
    burstFinishHandler = handleSimulateBurstFinish;
  }

  return (
    <div
      ref={rootRef}
      className="live-projector-root"
      data-slide={activeSlideId}
    >
      <LiveTopBar
        activeSlideId={activeSlideId}
        phaseLabel={snapshot.phaseLabel}
        connectionMode={effectiveConnectionMode}
        isPaused={isPaused}
        isFullscreen={isFullscreen}
        soundEnabled={soundEnabled}
        fullscreenNotice={fullscreenNotice}
        queuedCount={popupQueue.length}
        hasActivePopup={activePopup !== null}
        rotationProgressPercent={progressPercent}
        onSelectSlide={handleSelectSlide}
        onStepSlide={stepSlide}
        onTogglePause={handleTogglePause}
        onToggleFullscreen={handleToggleFullscreen}
        onToggleSound={handleToggleSound}
        onTriggerFirstDealPopup={handleTriggerFirstDealPopup}
        onTriggerRepechageMoment={handleTriggerRepechageMoment}
      />

      <main className="live-main-stage">
        {activeSlideId !== "bracket" && (
          <div className="live-slide-banner">
            <div>
              <span className="live-slide-kicker tabular-nums">
                Écran {currentSlide.index + 1} / {LIVE_SLIDES.length} ·{" "}
                {snapshot.tournamentTitle}
              </span>
              <h1 className="live-slide-title">{dynamicSlideTitle}</h1>
            </div>
            <p className="live-slide-subtitle">{dynamicSlideSubtitle}</p>
          </div>
        )}

        <div ref={stageRef} key={activeSlideId} className="live-stage-viewport">
          {activeSlideId === "pools" && (
            <PoolsView
              pools={snapshot.poolStandings}
              wildcardCandidates={snapshot.wildcardCandidates}
              qualifiedLookup={snapshot.qualifiedLookup}
              directTopRank={snapshot.directTopRank}
              wildcardRank={snapshot.wildcardRank}
              teamDisplayById={snapshot.teamDisplayById}
            />
          )}

          {activeSlideId === "best_fourths" && (
            <BestFourthsView
              candidates={snapshot.wildcardCandidates}
              wildcardSlotsAvailable={snapshot.wildcardSlotsAvailable}
              wildcardRank={snapshot.wildcardRank}
              directTopRank={snapshot.directTopRank}
              teamDisplayById={snapshot.teamDisplayById}
            />
          )}

          {activeSlideId === "tables" && (
            <ActiveTablesView matches={snapshot.activeMatches} />
          )}

          {activeSlideId === "bracket" && (
            <BracketView
              matches={effectiveBracketMatches}
              posterUrl={snapshot.posterUrl}
              winnerPhotoUrl={snapshot.winnerPhotoUrl}
              tournamentTitle={snapshot.tournamentTitle}
              repechageTeamIds={repechageTeamIds}
              focusPhase={bracketFocusPhase}
              activeBracketMoment={momentDirector.activeMoment}
              queuedBracketCount={momentDirector.queuedMomentsCount}
              soundEnabled={soundEnabled}
              isDemoBracket={isDemoBracket}
              onBracketMomentComplete={momentDirector.completeActiveMoment}
              onTriggerDeal={handleTriggerBracketDeal}
              onTriggerRepechageRoute={handleTriggerRepechageRoute}
              onSimulateMatchFinish={handleSimulateMatchFinish}
              onSimulateBurstFinish={burstFinishHandler}
              onResetDemoBracket={handleResetDemoBracket}
            />
          )}

          {activeSlideId === "poster" && (
            <PosterView
              posterUrl={snapshot.posterUrl}
              posterComment={snapshot.posterComment}
              winnerPhotoUrl={snapshot.winnerPhotoUrl}
              winnerPhotoCaption={snapshot.winnerPhotoCaption}
              tournamentTitle={snapshot.tournamentTitle}
              startTimeLabel={snapshot.startTimeLabel}
            />
          )}
        </div>
      </main>

      <footer className="live-footer-bar">
        <div className="live-footer-left">
          <span className="live-footer-status">{rotationStateText}</span>
          <span className="live-footer-hints">
            Touches 1–5 · V (Verdict) · R (Repêchage) · B (Arbre) · D (Demies) · F (Finale) · M (Fin match) · Espace (Pause)
          </span>
        </div>

        <div className="live-footer-dots" aria-hidden="true">
          {LIVE_SLIDES.map((slide) => {
            let dotActive = "false";
            if (slide.id === activeSlideId) {
              dotActive = "true";
            }
            return (
              <span
                key={slide.id}
                className="live-footer-dot"
                data-active={dotActive}
              />
            );
          })}
        </div>
      </footer>

      {activePopup !== null && momentDirector.activeMoment === null && (
        <LivePopupOverlay
          event={activePopup}
          queuedCount={popupQueue.length}
          winnerPhotoUrl={snapshot.winnerPhotoUrl}
          soundEnabled={soundEnabled}
          onComplete={handlePopupComplete}
        />
      )}

      {momentDirector.activeMoment !== null && (
        <MomentOverlay
          request={momentDirector.activeMoment}
          snapshot={snapshot}
          soundEnabled={soundEnabled}
          onComplete={(result) => {
            momentDirector.completeActiveMoment();
            if (
              result?.repechageTeamIds !== undefined &&
              result.repechageTeamIds.length > 0
            ) {
              setRepechageTeamIds(result.repechageTeamIds);
            }
            if (result?.focusPhase !== undefined) {
              setBracketFocusPhase(result.focusPhase);
              const clearFocusTimer = window.setTimeout(() => {
                setBracketFocusPhase(null);
              }, 4200);
              simTimeoutsRef.current.push(clearFocusTimer);
            }
            if (result?.nextSlide === "bracket") {
              setActiveSlideId("bracket");
              setElapsedMs(0);
              if (result.repechageTeamIds !== undefined) {
                momentDirector.triggerMoment("M3_bracket_deal", {
                  source: "auto",
                  forceReplay: true,
                  repechageTeamIds: result.repechageTeamIds,
                });
              }
            }
          }}
          onReplay={momentDirector.replayActiveMoment}
          onSelectDemoVariant={handleSelectRepechageDemoVariant}
          onSelectFinalVariant={handleSelectFinalVariant}
        />
      )}
    </div>
  );
}
