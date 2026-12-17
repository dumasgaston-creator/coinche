import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getClubAccountFromCookie } from "@/lib/auth/session";
import {
  CREATOR_PLAYER_KEYS,
  MAX_EQUIPPED_BADGES,
  findBadgeById,
} from "@/lib/badges/badges-catalog";
import { isCreatorPseudo } from "@/lib/badges/badges-engine";
import {
  assertTrustedMutationOrigin,
  buildSafeErrorResponse,
  getHashedRequestClientKey,
} from "@/lib/security/http";
import { checkServerRateLimit } from "@/lib/security/rate-limit";
import { normalizeComparisonKey } from "@/lib/security/sanitize";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const BADGES_SNAPSHOT_ROW_ID = "coincheirb-equipped-badges-v1";
const CACHE_TTL_MS = 15_000;

type EquippedBadgesRecord = Record<string, string[]>;

let memoryCache: { data: EquippedBadgesRecord; expiresAt: number } | null =
  null;

const saveEquippedSchema = z.object({
  badgeIds: z.array(z.string().trim().min(1).max(60)).max(MAX_EQUIPPED_BADGES),
});

function sanitizeBadgesRecord(raw: unknown): EquippedBadgesRecord {
  if (typeof raw !== "object" || raw === null) {
    return {};
  }
  const obj = raw as Record<string, unknown>;
  const clean: EquippedBadgesRecord = {};
  for (const [k, val] of Object.entries(obj)) {
    const normKey = normalizeComparisonKey(k);
    if (normKey.length === 0 || !Array.isArray(val)) {
      continue;
    }
    const isCreatorKey = CREATOR_PLAYER_KEYS.includes(normKey);
    const ids: string[] = [];
    for (const item of val) {
      if (
        typeof item === "string" &&
        findBadgeById(item) !== null &&
        !ids.includes(item) &&
        (item !== "creator" || isCreatorKey)
      ) {
        ids.push(item);
      }
      if (ids.length >= MAX_EQUIPPED_BADGES) {
        break;
      }
    }
    clean[normKey] = ids;
  }
  return clean;
}

async function loadEquippedBadgesMap(): Promise<EquippedBadgesRecord> {
  const now = Date.now();
  if (memoryCache !== null && memoryCache.expiresAt > now) {
    return memoryCache.data;
  }

  try {
    const adminClient = createSupabaseAdminClient();
    const { data } = await adminClient
      .from("tournament_live_snapshots")
      .select("state_json")
      .eq("id", BADGES_SNAPSHOT_ROW_ID)
      .single();

    if (data !== null && typeof data.state_json === "object" && data.state_json !== null) {
      const stateObj = data.state_json as Record<string, unknown>;
      const parsed = sanitizeBadgesRecord(stateObj.byKey);
      memoryCache = { data: parsed, expiresAt: now + CACHE_TTL_MS };
      return parsed;
    }
  } catch {
    // Repli memoire si Supabase indisponible ou ligne non creee
  }

  const fallback = memoryCache?.data ?? {};
  memoryCache = { data: fallback, expiresAt: now + CACHE_TTL_MS };
  return fallback;
}

// GET /api/badges/equipped : renvoie les badges equipes publics de tous les joueurs (cache 20s)
export async function GET(): Promise<NextResponse> {
  try {
    const byKey = await loadEquippedBadgesMap();
    return NextResponse.json(
      { byKey },
      {
        status: 200,
        headers: {
          "Cache-Control": "public, s-maxage=20, stale-while-revalidate=60",
        },
      },
    );
  } catch (error) {
    return buildSafeErrorResponse(error);
  }
}

// POST /api/badges/equipped : enregistre les badges equipes du joueur connecte (anti-IDOR strict)
export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    assertTrustedMutationOrigin(request);
    const bucketKey = getHashedRequestClientKey(request, "badges-equip");
    const rateDecision = await checkServerRateLimit({
      bucketKey,
      maxAttempts: 40,
      windowSeconds: 60,
      blockSeconds: 120,
    });
    if (!rateDecision.allowed) {
      return NextResponse.json(
        { error: "Trop de modifications de badges. Patientez quelques secondes." },
        { status: 429 },
      );
    }

    const account = await getClubAccountFromCookie();
    if (account === null) {
      return NextResponse.json(
        { error: "Connexion requise pour synchroniser tes badges sur ton profil." },
        { status: 401 },
      );
    }

    const rawBody: unknown = await request.json();
    const parsed = saveEquippedSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Liste de badges invalide." },
        { status: 400 },
      );
    }

    const callerIsCreator = isCreatorPseudo(account.pseudo);
    const cleanIds: string[] = [];
    for (const id of parsed.data.badgeIds) {
      if (id === "creator" && !callerIsCreator) {
        continue;
      }
      if (findBadgeById(id) !== null && !cleanIds.includes(id)) {
        cleanIds.push(id);
      }
      if (cleanIds.length >= MAX_EQUIPPED_BADGES) {
        break;
      }
    }

    const currentMap = await loadEquippedBadgesMap();
    const nextMap: EquippedBadgesRecord = { ...currentMap };

    // Indexe sous le pseudo ET le prenom du compte connecte pr l'affichage au classement
    const pseudoKey = normalizeComparisonKey(account.pseudo);
    const firstNameKey = normalizeComparisonKey(account.firstName);
    if (pseudoKey.length > 0) {
      nextMap[pseudoKey] = cleanIds;
    }
    if (firstNameKey.length > 0) {
      nextMap[firstNameKey] = cleanIds;
    }

    let persisted = false;
    try {
      const adminClient = createSupabaseAdminClient();
      const { error } = await adminClient
        .from("tournament_live_snapshots")
        .upsert({
          id: BADGES_SNAPSHOT_ROW_ID,
          revision: Math.floor(Date.now() / 1000),
          state_json: { byKey: nextMap },
          updated_at: new Date().toISOString(),
        });
      if (error === null) {
        persisted = true;
      }
    } catch {
      persisted = false;
    }

    memoryCache = {
      data: nextMap,
      expiresAt: Date.now() + CACHE_TTL_MS,
    };

    return NextResponse.json(
      {
        badgeIds: cleanIds,
        persisted,
        byKey: nextMap,
      },
      { status: 200 },
    );
  } catch (error) {
    return buildSafeErrorResponse(error);
  }
}
