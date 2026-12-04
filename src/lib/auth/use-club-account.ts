"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CASUAL_LOCAL_EVENT,
  CASUAL_STORE_KEY,
  PLAYER_DIRECTORY_STORE_KEY,
} from "@/lib/casual/casual-store";

export interface ClubAccountProfile {
  id: string;
  pseudo: string;
  firstName: string;
  schoolYear: string;
}

interface ClubAccountApiPayload {
  authenticated?: boolean;
  account?: ClubAccountProfile | null;
  verifiedPseudos?: string[];
  renamedSeason?: {
    directory?: unknown[];
    games?: unknown[];
    resetAt?: string;
  } | null;
  error?: string;
}

const CLUB_ACCOUNT_EVENT = "coincheirb-club-account-changed";

export function useClubAccount(): {
  account: ClubAccountProfile | null;
  verifiedPseudos: string[];
  loading: boolean;
  register: (params: {
    pseudo: string;
    firstName: string;
    password: string;
    linkedGuestName?: string;
  }) => Promise<{ ok: boolean; error: string | null }>;
  login: (params: {
    pseudo: string;
    password: string;
  }) => Promise<{ ok: boolean; error: string | null }>;
  updateProfile: (params: {
    pseudo: string;
    firstName: string;
  }) => Promise<{ ok: boolean; error: string | null }>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
} {
  const [account, setAccount] = useState<ClubAccountProfile | null>(null);
  const [verifiedPseudos, setVerifiedPseudos] = useState<string[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/club-account", {
        method: "GET",
        cache: "no-store",
      });
      if (res.ok) {
        const data = (await res.json()) as ClubAccountApiPayload;
        setAccount(data.account ?? null);
        if (Array.isArray(data.verifiedPseudos)) {
          setVerifiedPseudos(data.verifiedPseudos);
        }
      }
    } catch {
      // Ignore erreur reseau
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const onChanged = () => {
      void refresh();
    };
    window.addEventListener(CLUB_ACCOUNT_EVENT, onChanged);
    return () => {
      window.removeEventListener(CLUB_ACCOUNT_EVENT, onChanged);
    };
  }, [refresh]);

  const register = useCallback(
    async (params: {
      pseudo: string;
      firstName: string;
      password: string;
      linkedGuestName?: string;
    }) => {
      try {
        const payload: Record<string, unknown> = {
          mode: "register",
          pseudo: params.pseudo,
          firstName: params.firstName,
          password: params.password,
        };
        if (
          params.linkedGuestName !== undefined &&
          params.linkedGuestName.trim().length >= 2
        ) {
          payload.linkedGuestName = params.linkedGuestName.trim();
        }
        const res = await fetch("/api/auth/club-account", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = (await res.json().catch(() => null)) as
          | ClubAccountApiPayload
          | null;
        if (!res.ok) {
          return {
            ok: false,
            error: data?.error ?? "Création de compte impossible.",
          };
        }
        setAccount(data?.account ?? null);
        if (Array.isArray(data?.verifiedPseudos)) {
          setVerifiedPseudos(data.verifiedPseudos);
        }
        window.dispatchEvent(new CustomEvent(CLUB_ACCOUNT_EVENT));
        return { ok: true, error: null };
      } catch {
        return { ok: false, error: "Erreur réseau lors de l'inscription." };
      }
    },
    [],
  );

  const login = useCallback(
    async (params: { pseudo: string; password: string }) => {
      try {
        const res = await fetch("/api/auth/club-account", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: "login",
            pseudo: params.pseudo,
            password: params.password,
          }),
        });
        const data = (await res.json().catch(() => null)) as
          | ClubAccountApiPayload
          | null;
        if (!res.ok) {
          return {
            ok: false,
            error: data?.error ?? "Identifiants incorrects.",
          };
        }
        setAccount(data?.account ?? null);
        if (Array.isArray(data?.verifiedPseudos)) {
          setVerifiedPseudos(data.verifiedPseudos);
        }
        window.dispatchEvent(new CustomEvent(CLUB_ACCOUNT_EVENT));
        return { ok: true, error: null };
      } catch {
        return { ok: false, error: "Erreur réseau lors de la connexion." };
      }
    },
    [],
  );

  const updateProfile = useCallback(
    async (params: { pseudo: string; firstName: string }) => {
      try {
        const res = await fetch("/api/auth/club-account", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            pseudo: params.pseudo,
            firstName: params.firstName,
          }),
        });
        const data = (await res.json().catch(() => null)) as
          | ClubAccountApiPayload
          | null;
        if (!res.ok) {
          return {
            ok: false,
            error: data?.error ?? "Modification impossible.",
          };
        }
        setAccount(data?.account ?? null);
        if (Array.isArray(data?.verifiedPseudos)) {
          setVerifiedPseudos(data.verifiedPseudos);
        }
        if (
          typeof window !== "undefined" &&
          data?.renamedSeason !== undefined &&
          data?.renamedSeason !== null
        ) {
          if (typeof data.renamedSeason.resetAt === "string") {
            window.localStorage.setItem(
              "coincheirb-season-reset-at",
              data.renamedSeason.resetAt,
            );
          }
          if (Array.isArray(data.renamedSeason.directory)) {
            window.localStorage.setItem(
              PLAYER_DIRECTORY_STORE_KEY,
              JSON.stringify(data.renamedSeason.directory),
            );
          }
          if (Array.isArray(data.renamedSeason.games)) {
            window.localStorage.setItem(
              CASUAL_STORE_KEY,
              JSON.stringify(data.renamedSeason.games),
            );
          }
          window.dispatchEvent(new CustomEvent(CASUAL_LOCAL_EVENT));
        }
        window.dispatchEvent(new CustomEvent(CLUB_ACCOUNT_EVENT));
        return { ok: true, error: null };
      } catch {
        return { ok: false, error: "Erreur réseau lors de la modification." };
      }
    },
    [],
  );

  const logout = useCallback(async () => {
    try {
      await fetch("/api/auth/club-account", { method: "DELETE" });
    } catch {
      // Ignore
    }
    setAccount(null);
    window.dispatchEvent(new CustomEvent(CLUB_ACCOUNT_EVENT));
  }, []);

  return {
    account,
    verifiedPseudos,
    loading,
    register,
    login,
    updateProfile,
    logout,
    refresh,
  };
}
