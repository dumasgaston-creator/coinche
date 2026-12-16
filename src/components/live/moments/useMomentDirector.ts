"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { TournamentStatus } from "@/types/database";
import { subscribeLiveMomentTriggers } from "@/components/live/moments/moment-bus";
import type {
  BracketAdvancePayload,
  DemoFinalVariant,
  DemoRepechageVariant,
  DirectorPriorityLayer,
  LiveMomentId,
  LiveMomentRequest,
  LiveMomentSource,
} from "@/components/live/moments/types";

export interface UseMomentDirectorParams {
  tournamentId: string;
  tournamentStatus: TournamentStatus;
  poolCompletionRatio: number;
  hasWildcardCandidates: boolean;
  hasActivePopup: boolean;
  isPaused: boolean;
}

export interface UseMomentDirectorResult {
  activeMoment: LiveMomentRequest | null;
  queuedMomentsCount: number;
  directorLayer: DirectorPriorityLayer;
  shouldPausePopups: boolean;
  shouldPauseRotation: boolean;
  triggerMoment: (
    momentId: LiveMomentId,
    options?: {
      source?: LiveMomentSource;
      dedupeKey?: string;
      forceReplay?: boolean;
      demoVariant?: DemoRepechageVariant;
      demoFinalVariant?: DemoFinalVariant;
      repechageTeamIds?: string[];
      bracketAdvance?: BracketAdvancePayload;
    },
  ) => void;
  completeActiveMoment: () => void;
  replayActiveMoment: () => void;
}

const MAX_SEEN_MOMENTS = 40;

// Orchestrateur prioritaire : moment > pop-up > rotation
export function useMomentDirector(
  params: UseMomentDirectorParams,
): UseMomentDirectorResult {
  const [activeMoment, setActiveMoment] = useState<LiveMomentRequest | null>(
    null,
  );
  const [momentQueue, setMomentQueue] = useState<LiveMomentRequest[]>([]);

  const seenAutoKeysRef = useRef<string[]>([]);
  const seqRef = useRef<number>(0);
  const prevStatusRef = useRef<TournamentStatus>(params.tournamentStatus);
  const prevPoolRatioRef = useRef<number>(params.poolCompletionRatio);

  const enqueueMoment = useCallback(
    (
      momentId: LiveMomentId,
      options?: {
        source?: LiveMomentSource;
        dedupeKey?: string;
        forceReplay?: boolean;
        demoVariant?: DemoRepechageVariant;
        demoFinalVariant?: DemoFinalVariant;
        repechageTeamIds?: string[];
        bracketAdvance?: BracketAdvancePayload;
      },
    ) => {
      const source = options?.source ?? "admin";
      const forceReplay = options?.forceReplay ?? false;
      const dedupeKey =
        options?.dedupeKey ?? `${source}:${momentId}:${params.tournamentId}`;

      if (!forceReplay && seenAutoKeysRef.current.includes(dedupeKey)) {
        return;
      }

      if (!seenAutoKeysRef.current.includes(dedupeKey)) {
        seenAutoKeysRef.current.push(dedupeKey);
        if (seenAutoKeysRef.current.length > MAX_SEEN_MOMENTS) {
          seenAutoKeysRef.current.shift();
        }
      }

      seqRef.current += 1;
      const request: LiveMomentRequest = {
        id: `moment-${Date.now()}-${seqRef.current}`,
        momentId,
        source,
        dedupeKey,
        createdAt: new Date().toISOString(),
        forceReplay,
      };
      if (options?.demoVariant !== undefined) {
        request.demoVariant = options.demoVariant;
      }
      if (options?.demoFinalVariant !== undefined) {
        request.demoFinalVariant = options.demoFinalVariant;
      }
      if (options?.repechageTeamIds !== undefined) {
        request.repechageTeamIds = options.repechageTeamIds;
      }
      if (options?.bracketAdvance !== undefined) {
        request.bracketAdvance = options.bracketAdvance;
      }

      setMomentQueue((prev) => [...prev, request]);
    },
    [params.tournamentId],
  );

  // Depile le prochain moment des que l'ecran est libre
  useEffect(() => {
    if (activeMoment !== null || momentQueue.length === 0) {
      return;
    }
    const next = momentQueue[0];
    if (next === undefined) {
      return;
    }
    setActiveMoment(next);
    setMomentQueue((prev) => prev.slice(1));
  }, [activeMoment, momentQueue]);

  // Ecoute les declenchements manuels admin / demo (BroadcastChannel + storage + Supabase Realtime)
  useEffect(() => {
    const unsubscribe = subscribeLiveMomentTriggers((msg) => {
      enqueueMoment(msg.momentId, {
        source: msg.source,
        forceReplay: msg.forceReplay,
        demoVariant: msg.demoVariant,
        demoFinalVariant: msg.demoFinalVariant,
      });
    });
    return unsubscribe;
  }, [enqueueMoment]);

  // Declenchement automatique sur changement d'etat du tournoi
  useEffect(() => {
    const prevStatus = prevStatusRef.current;
    const prevRatio = prevPoolRatioRef.current;
    prevStatusRef.current = params.tournamentStatus;
    prevPoolRatioRef.current = params.poolCompletionRatio;

    const poolsJustFinished =
      params.tournamentStatus === "pools" &&
      prevRatio < 1 &&
      params.poolCompletionRatio >= 1;

    const enteredKnockoutFromPools =
      prevStatus === "pools" &&
      (params.tournamentStatus === "round_of_16" ||
        params.tournamentStatus === "quarterfinals");

    if (poolsJustFinished || enteredKnockoutFromPools) {
      enqueueMoment("M1_verdict", {
        source: "auto",
        dedupeKey: `auto:M1_verdict:${params.tournamentId}`,
        forceReplay: false,
      });
      if (params.hasWildcardCandidates) {
        enqueueMoment("M2_repechage", {
          source: "auto",
          dedupeKey: `auto:M2_repechage:${params.tournamentId}`,
          forceReplay: false,
        });
      }
    }

    if (prevStatus !== "semifinals" && params.tournamentStatus === "semifinals") {
      enqueueMoment("M4_semifinals", {
        source: "auto",
        dedupeKey: `auto:M4_semifinals:${params.tournamentId}`,
        forceReplay: false,
      });
    }

    if (prevStatus !== "final" && params.tournamentStatus === "final") {
      enqueueMoment("M5_final", {
        source: "auto",
        dedupeKey: `auto:M5_final_intro:${params.tournamentId}`,
        forceReplay: false,
        demoFinalVariant: "intro",
      });
    }

    if (prevStatus !== "completed" && params.tournamentStatus === "completed") {
      enqueueMoment("M5_final", {
        source: "auto",
        dedupeKey: `auto:M5_final_champion:${params.tournamentId}`,
        forceReplay: false,
        demoFinalVariant: "champion",
      });
    }
  }, [
    params.tournamentId,
    params.tournamentStatus,
    params.poolCompletionRatio,
    params.hasWildcardCandidates,
    enqueueMoment,
  ]);

  const completeActiveMoment = useCallback(() => {
    setActiveMoment(null);
  }, []);

  const replayActiveMoment = useCallback(() => {
    setActiveMoment((current) => {
      if (current === null) {
        return null;
      }
      seqRef.current += 1;
      const replayed: LiveMomentRequest = {
        ...current,
        id: `moment-replay-${Date.now()}-${seqRef.current}`,
        createdAt: new Date().toISOString(),
        forceReplay: true,
      };
      return replayed;
    });
  }, []);

  const triggerMoment = useCallback(
    (
      momentId: LiveMomentId,
      options?: {
        source?: LiveMomentSource;
        dedupeKey?: string;
        forceReplay?: boolean;
        demoVariant?: DemoRepechageVariant;
        demoFinalVariant?: DemoFinalVariant;
        repechageTeamIds?: string[];
        bracketAdvance?: BracketAdvancePayload;
      },
    ) => {
      enqueueMoment(momentId, {
        source: options?.source ?? "admin",
        dedupeKey: options?.dedupeKey,
        forceReplay: options?.forceReplay ?? true,
        demoVariant: options?.demoVariant,
        demoFinalVariant: options?.demoFinalVariant,
        repechageTeamIds: options?.repechageTeamIds,
        bracketAdvance: options?.bracketAdvance,
      });
    },
    [enqueueMoment],
  );

  let directorLayer: DirectorPriorityLayer = "rotation";
  if (activeMoment !== null) {
    directorLayer = "moment";
  } else if (params.hasActivePopup) {
    directorLayer = "popup";
  }

  const shouldPausePopups = activeMoment !== null;
  const shouldPauseRotation =
    activeMoment !== null || params.hasActivePopup || params.isPaused;

  return {
    activeMoment,
    queuedMomentsCount: momentQueue.length,
    directorLayer,
    shouldPausePopups,
    shouldPauseRotation,
    triggerMoment,
    completeActiveMoment,
    replayActiveMoment,
  };
}
