import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/guards";
import { getServerEnv } from "@/lib/env/server";
import {
  assertTrustedMutationOrigin,
  buildSafeErrorResponse,
  getHashedRequestClientKey,
} from "@/lib/security/http";
import { checkServerRateLimit } from "@/lib/security/rate-limit";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { buildDemoEveningRecapPayload } from "@/lib/recap/recap-builder";
import type {
  EveningRecapPayload,
  TournamentFinishedSignal,
} from "@/lib/recap/types";

const MEMORY_CACHE_TTL_MS = 60_000;

interface CachedRecapRecord {
  payload: EveningRecapPayload;
  expiresAtMs: number;
}

const memoryRecapCache = new Map<string, CachedRecapRecord>();

const getQuerySchema = z.object({
  tournamentId: z.string().trim().min(1).max(80).optional(),
  teamCode: z.string().trim().min(1).max(32).optional(),
});

const postRecapActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("capture_pre_evening_snapshot"),
    tournamentId: z.string().trim().min(1).max(80),
    schoolYear: z.string().trim().min(4).max(20).default("2026-2027"),
    entries: z
      .array(
        z.object({
          playerId: z.string().trim().min(1).max(80),
          displayName: z.string().trim().min(1).max(80),
          rank: z.number().int().min(1).max(500),
          points: z.number().int().min(0).max(100000),
        }),
      )
      .max(200),
  }),
  z.object({
    action: z.literal("publish_tournament_finished"),
    tournamentId: z.string().trim().min(1).max(80),
    schoolYear: z.string().trim().min(4).max(20).default("2026-2027"),
  }),
]);

async function loadOrComputeBaseRecap(
  tournamentId: string,
): Promise<EveningRecapPayload> {
  const now = Date.now();
  const cached = memoryRecapCache.get(tournamentId);
  if (cached !== undefined && cached.expiresAtMs > now) {
    return cached.payload;
  }

  // 1. Tente la lecture directe dans la table cache Supabase (1 lecture legere)
  try {
    const adminClient = createSupabaseAdminClient();
    const { data } = await adminClient
      .from("evening_recap_cache")
      .select("recap_json")
      .eq("tournament_id", tournamentId)
      .single();

    if (data !== null && typeof data.recap_json === "object" && data.recap_json !== null) {
      const fromDb = data.recap_json as EveningRecapPayload;
      memoryRecapCache.set(tournamentId, {
        payload: fromDb,
        expiresAtMs: now + MEMORY_CACHE_TTL_MS,
      });
      return fromDb;
    }
  } catch {
    // Repli local si Supabase non configure ou table vide
  }

  // 2. Calcul unique + mise en cache memoire (100 telephones -> 1 seul calcul)
  const computed = buildDemoEveningRecapPayload({ tournamentId });
  memoryRecapCache.set(tournamentId, {
    payload: computed,
    expiresAtMs: now + MEMORY_CACHE_TTL_MS,
  });
  return computed;
}

// GET /api/recap/evening : sert le recap JSON pre-calcule et mis en cache (100 mobiles simultanes)
export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const rawParams = {
      tournamentId: request.nextUrl.searchParams.get("tournamentId") ?? undefined,
      teamCode: request.nextUrl.searchParams.get("teamCode") ?? undefined,
    };

    const parsed = getQuerySchema.safeParse(rawParams);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Paramètres de requête récap invalides." },
        { status: 400 },
      );
    }

    const tournamentId =
      parsed.data.tournamentId ?? "00000000-0000-4000-8000-000000000001";
    const teamCode = parsed.data.teamCode ?? null;

    const basePayload = await loadOrComputeBaseRecap(tournamentId);

    // Ajoute uniquement le parcours personnel si un code d'equipe est fourni
    let responsePayload = basePayload;
    if (teamCode !== null && teamCode.length > 0) {
      const withPersonal = buildDemoEveningRecapPayload({
        tournamentId,
        teamCode,
      });
      responsePayload = {
        ...basePayload,
        personalJourney: withPersonal.personalJourney,
      };
    }

    let cacheControl =
      "public, s-maxage=60, stale-while-revalidate=120";
    if (teamCode !== null) {
      cacheControl = "private, max-age=30";
    }

    return NextResponse.json(responsePayload, {
      status: 200,
      headers: {
        "Cache-Control": cacheControl,
      },
    });
  } catch (error) {
    return buildSafeErrorResponse(error);
  }
}

// POST /api/recap/evening : capture snapshot pre-soiree ou diffuse le signal leger "tournoi termine"
export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    assertTrustedMutationOrigin(request);
    const bucketKey = getHashedRequestClientKey(request, "admin-recap");
    const rateDecision = await checkServerRateLimit({
      bucketKey,
      maxAttempts: 20,
      windowSeconds: 60,
      blockSeconds: 180,
    });
    if (!rateDecision.allowed) {
      return NextResponse.json(
        { error: "Trop de requêtes sur le récap. Patientez quelques secondes." },
        { status: 429 },
      );
    }

    await requireAdmin();

    const rawBody: unknown = await request.json();
    const parsed = postRecapActionSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Charge utile récap invalide." },
        { status: 400 },
      );
    }

    const payload = parsed.data;

    if (payload.action === "capture_pre_evening_snapshot") {
      let persisted = false;
      try {
        const adminClient = createSupabaseAdminClient();
        const { error } = await adminClient
          .from("annual_ranking_snapshots")
          .upsert({
            tournament_id: payload.tournamentId,
            school_year: payload.schoolYear,
            entries_json: payload.entries,
            captured_at: new Date().toISOString(),
          });
        if (error === null) {
          persisted = true;
        }
      } catch {
        persisted = false;
      }

      return NextResponse.json(
        {
          action: payload.action,
          tournamentId: payload.tournamentId,
          capturedCount: payload.entries.length,
          persisted,
        },
        { status: 200 },
      );
    }

    // Action : publish_tournament_finished -> calcule 1 fois, met en cache, diffuse le signal leger
    const computed = buildDemoEveningRecapPayload({
      tournamentId: payload.tournamentId,
    });
    memoryRecapCache.set(payload.tournamentId, {
      payload: computed,
      expiresAtMs: Date.now() + MEMORY_CACHE_TTL_MS,
    });

    let persistedCache = false;
    try {
      const adminClient = createSupabaseAdminClient();
      const { error } = await adminClient
        .from("evening_recap_cache")
        .upsert({
          tournament_id: payload.tournamentId,
          school_year: payload.schoolYear,
          recap_json: computed,
          computed_at: computed.computedAt,
        });
      if (error === null) {
        persistedCache = true;
      }
    } catch {
      persistedCache = false;
    }

    const signal: TournamentFinishedSignal = {
      type: "coincheirb:tournament-finished",
      tournamentId: payload.tournamentId,
      sentAt: new Date().toISOString(),
    };

    let broadcastedRealtime = false;
    try {
      const env = getServerEnv();
      const broadcastUrl = `${env.NEXT_PUBLIC_SUPABASE_URL.replace(/\/$/, "")}/realtime/v1/api/broadcast`;
      const rtRes = await fetch(broadcastUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: env.SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        },
        body: JSON.stringify({
          messages: [
            {
              topic: "realtime:coincheirb-recap-signal",
              event: "tournament_finished",
              payload: signal,
            },
          ],
        }),
      });
      if (rtRes.ok) {
        broadcastedRealtime = true;
      }
    } catch {
      broadcastedRealtime = false;
    }

    return NextResponse.json(
      {
        action: payload.action,
        tournamentId: payload.tournamentId,
        persistedCache,
        broadcastedRealtime,
        signal,
      },
      { status: 200 },
    );
  } catch (error) {
    return buildSafeErrorResponse(error);
  }
}
