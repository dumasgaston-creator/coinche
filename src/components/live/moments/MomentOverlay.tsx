"use client";

import { useMemo } from "react";
import { buildDemoRepechagePayload } from "@/components/live/demo-data";
import { RepechageMoment } from "@/components/live/moments/RepechageMoment";
import { VerdictMoment } from "@/components/live/moments/VerdictMoment";
import { SemifinalsMoment } from "@/components/live/moments/SemifinalsMoment";
import { FinalMoment } from "@/components/live/moments/FinalMoment";
import {
  resolveFinalPayload,
  resolveSemifinalsPayload,
  resolveVerdictPayload,
} from "@/components/live/moments/moment-payloads";
import type {
  DemoFinalVariant,
  DemoRepechageVariant,
  LiveMomentRequest,
  RepechageMomentPayload,
} from "@/components/live/moments/types";
import type { LiveTournamentSnapshot } from "@/components/live/types";

interface MomentOverlayProps {
  request: LiveMomentRequest;
  snapshot: LiveTournamentSnapshot;
  soundEnabled: boolean;
  onComplete: (result?: {
    nextSlide?: "bracket";
    repechageTeamIds?: string[];
    focusPhase?: "semifinals" | "final";
  }) => void;
  onReplay: () => void;
  onSelectDemoVariant: (variant: DemoRepechageVariant) => void;
  onSelectFinalVariant?: (variant: DemoFinalVariant) => void;
}

// Routeur visuel du MomentDirector (Couche B GSAP au-dessus de /live)
export function MomentOverlay(props: MomentOverlayProps) {
  const activeDemoVariant: DemoRepechageVariant =
    props.request.demoVariant ?? "tie";

  const repechagePayload = useMemo<RepechageMomentPayload>(() => {
    const useLiveData =
      props.request.demoVariant === undefined &&
      props.snapshot.wildcardCandidates.length > 0;

    if (useLiveData) {
      return {
        candidates: props.snapshot.wildcardCandidates,
        wildcardSlotsAvailable: Math.max(
          1,
          props.snapshot.wildcardSlotsAvailable,
        ),
        wildcardRank: props.snapshot.wildcardRank ?? 4,
        directTopRank: props.snapshot.directTopRank ?? 3,
        teamDisplayById: props.snapshot.teamDisplayById ?? {},
        isDemoData: false,
      };
    }

    return buildDemoRepechagePayload(activeDemoVariant);
  }, [props.request.demoVariant, props.snapshot, activeDemoVariant]);

  const verdictPayload = useMemo(() => {
    return resolveVerdictPayload(props.snapshot);
  }, [props.snapshot]);

  const semifinalsPayload = useMemo(() => {
    return resolveSemifinalsPayload(props.snapshot);
  }, [props.snapshot]);

  const finalPayload = useMemo(() => {
    return resolveFinalPayload(props.snapshot, props.request.demoFinalVariant);
  }, [props.snapshot, props.request.demoFinalVariant]);

  if (props.request.momentId === "M1_verdict") {
    return (
      <VerdictMoment
        requestId={props.request.id}
        payload={verdictPayload}
        soundEnabled={props.soundEnabled}
        onComplete={() => props.onComplete()}
        onReplay={props.onReplay}
      />
    );
  }

  if (props.request.momentId === "M2_repechage") {
    return (
      <RepechageMoment
        requestId={props.request.id}
        payload={repechagePayload}
        soundEnabled={props.soundEnabled}
        onComplete={(repechageTeamIds) =>
          props.onComplete({ nextSlide: "bracket", repechageTeamIds })
        }
        onReplay={props.onReplay}
        onSelectDemoVariant={props.onSelectDemoVariant}
        activeDemoVariant={activeDemoVariant}
      />
    );
  }

  if (props.request.momentId === "M4_semifinals") {
    return (
      <SemifinalsMoment
        requestId={props.request.id}
        payload={semifinalsPayload}
        soundEnabled={props.soundEnabled}
        onComplete={() =>
          props.onComplete({ nextSlide: "bracket", focusPhase: "semifinals" })
        }
        onReplay={props.onReplay}
      />
    );
  }

  if (props.request.momentId === "M5_final") {
    return (
      <FinalMoment
        requestId={props.request.id}
        payload={finalPayload}
        soundEnabled={props.soundEnabled}
        onComplete={() => props.onComplete({ nextSlide: "bracket" })}
        onReplay={props.onReplay}
        onSelectMode={props.onSelectFinalVariant}
      />
    );
  }

  return null;
}
