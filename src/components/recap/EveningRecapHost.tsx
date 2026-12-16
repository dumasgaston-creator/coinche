"use client";

import { useCallback, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { EveningRecapStories } from "@/components/recap/EveningRecapStories";
import {
  hasSeenRecap,
  markRecapSeen,
  subscribeEveningRecapTriggers,
} from "@/lib/recap/recap-signal";
import type { EveningRecapPayload } from "@/lib/recap/types";

function readStoredTeamCode(): string | null {
  if (typeof window === "undefined") {
    return null;
  }
  const candidateKeys = [
    "coincheirb-team-code",
    "coincheirb-active-team-code",
  ];
  for (const key of candidateKeys) {
    try {
      const val = window.localStorage.getItem(key);
      if (val !== null && val.trim().length > 0) {
        return val.trim();
      }
    } catch {
      // Ignore
    }
  }
  return null;
}

// Ecouteur global du signal "tournoi termine" sur les 5 onglets mobiles (hors /live et /admin)
export function EveningRecapHost() {
  const pathname = usePathname();
  const [payload, setPayload] = useState<EveningRecapPayload | null>(null);
  const [activeTournamentId, setActiveTournamentId] = useState<string | null>(
    null,
  );

  const isExcludedRoute =
    pathname.startsWith("/live") || pathname.startsWith("/admin");

  const fetchAndOpenRecap = useCallback(
    async (params: { tournamentId?: string | null; teamCode?: string | null }) => {
      const search = new URLSearchParams();
      if (
        params.tournamentId !== undefined &&
        params.tournamentId !== null &&
        params.tournamentId.length > 0
      ) {
        search.set("tournamentId", params.tournamentId);
      }
      const resolvedCode = params.teamCode ?? readStoredTeamCode();
      if (resolvedCode !== null && resolvedCode.length > 0) {
        search.set("teamCode", resolvedCode);
      }

      const qs = search.toString();
      let url = "/api/recap/evening";
      if (qs.length > 0) {
        url = `/api/recap/evening?${qs}`;
      }

      try {
        const res = await fetch(url, { method: "GET" });
        if (!res.ok) {
          return;
        }
        const json = (await res.json()) as EveningRecapPayload;
        setActiveTournamentId(json.tournamentId);
        setPayload(json);
      } catch {
        // Ignore erreur reseau transitoire
      }
    },
    [],
  );

  // Ecoute du signal temps reel + bouton "Revoir le recap"
  useEffect(() => {
    if (isExcludedRoute) {
      return;
    }

    const unsubscribe = subscribeEveningRecapTriggers({
      onTournamentFinished: (signal) => {
        if (hasSeenRecap(signal.tournamentId)) {
          return;
        }
        void fetchAndOpenRecap({ tournamentId: signal.tournamentId });
      },
      onManualOpen: (detail) => {
        void fetchAndOpenRecap({
          tournamentId: detail.tournamentId,
          teamCode: detail.teamCode,
        });
      },
    });

    return unsubscribe;
  }, [isExcludedRoute, fetchAndOpenRecap]);

  // Support URL ?recap=1 pour test rapide mobile 375px
  useEffect(() => {
    if (isExcludedRoute) {
      return;
    }
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get("recap") === "1") {
        void fetchAndOpenRecap({ teamCode: params.get("code") });
      }
    } catch {
      // Ignore
    }
  }, [isExcludedRoute, fetchAndOpenRecap]);

  if (isExcludedRoute || payload === null) {
    return null;
  }

  return (
    <EveningRecapStories
      payload={payload}
      onClose={() => {
        if (activeTournamentId !== null) {
          markRecapSeen(activeTournamentId);
        }
        setPayload(null);
      }}
      onRequestPersonalCode={(code) => {
        try {
          window.localStorage.setItem("coincheirb-team-code", code);
        } catch {
          // Ignore
        }
        void fetchAndOpenRecap({
          tournamentId: activeTournamentId,
          teamCode: code,
        });
      }}
    />
  );
}
