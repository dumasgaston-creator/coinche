import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/guards";
import { getClubAccountFromCookie } from "@/lib/auth/session";
import {
  assertTrustedMutationOrigin,
  buildSafeErrorResponse,
  getHashedRequestClientKey,
} from "@/lib/security/http";
import { checkServerRateLimit } from "@/lib/security/rate-limit";
import { sanitizePlainName } from "@/lib/security/sanitize";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const PROPOSALS_SNAPSHOT_ROW_ID = "coincheirb-badge-proposals-v1";
const MAX_PROPOSALS = 200;

export type BadgeProposalStatus = "pending" | "approved" | "rejected";

export interface BadgeProposalRecord {
  id: string;
  badgeName: string;
  conditionText: string;
  authorLabel: string;
  contextLabel: string;
  status: BadgeProposalStatus;
  createdAt: string;
}

let memoryProposals: BadgeProposalRecord[] = [];

const createProposalSchema = z.object({
  badgeName: z.string().trim().min(2).max(50),
  conditionText: z.string().trim().min(4).max(200),
  authorLabel: z.string().trim().max(40).optional(),
  contextLabel: z.string().trim().max(40).optional(),
});

const patchProposalSchema = z.object({
  proposalId: z.string().trim().min(2).max(80),
  status: z.enum(["pending", "approved", "rejected"]),
});

function sanitizeProposalList(raw: unknown): BadgeProposalRecord[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const clean: BadgeProposalRecord[] = [];
  for (const item of raw) {
    if (typeof item !== "object" || item === null) {
      continue;
    }
    const obj = item as Record<string, unknown>;
    if (
      typeof obj.id !== "string" ||
      typeof obj.badgeName !== "string" ||
      typeof obj.conditionText !== "string"
    ) {
      continue;
    }
    let status: BadgeProposalStatus = "pending";
    if (obj.status === "approved" || obj.status === "rejected") {
      status = obj.status;
    }
    let authorLabel = "Joueur";
    if (typeof obj.authorLabel === "string" && obj.authorLabel.length > 0) {
      authorLabel = obj.authorLabel;
    }
    let contextLabel = "Match";
    if (typeof obj.contextLabel === "string" && obj.contextLabel.length > 0) {
      contextLabel = obj.contextLabel;
    }
    let createdAt = new Date().toISOString();
    if (typeof obj.createdAt === "string" && obj.createdAt.length > 0) {
      createdAt = obj.createdAt;
    }
    clean.push({
      id: obj.id,
      badgeName: obj.badgeName,
      conditionText: obj.conditionText,
      authorLabel,
      contextLabel,
      status,
      createdAt,
    });
  }
  return clean.slice(0, MAX_PROPOSALS);
}

async function loadProposals(): Promise<BadgeProposalRecord[]> {
  try {
    const adminClient = createSupabaseAdminClient();
    const { data } = await adminClient
      .from("tournament_live_snapshots")
      .select("state_json")
      .eq("id", PROPOSALS_SNAPSHOT_ROW_ID)
      .single();

    if (
      data !== null &&
      typeof data.state_json === "object" &&
      data.state_json !== null
    ) {
      const obj = data.state_json as Record<string, unknown>;
      const list = sanitizeProposalList(obj.proposals);
      memoryProposals = list;
      return list;
    }
  } catch {
    // Repli memoire
  }
  return memoryProposals;
}

async function saveProposals(list: BadgeProposalRecord[]): Promise<boolean> {
  const trimmed = list.slice(0, MAX_PROPOSALS);
  memoryProposals = trimmed;
  try {
    const adminClient = createSupabaseAdminClient();
    const { error } = await adminClient
      .from("tournament_live_snapshots")
      .upsert({
        id: PROPOSALS_SNAPSHOT_ROW_ID,
        revision: Math.floor(Date.now() / 1000),
        state_json: { proposals: trimmed },
        updated_at: new Date().toISOString(),
      });
    return error === null;
  } catch {
    return false;
  }
}

// GET /api/badges/proposals : reserve a l'admin pour consulter les propositions joueurs
export async function GET(): Promise<NextResponse> {
  try {
    await requireAdmin();
    const proposals = await loadProposals();
    return NextResponse.json({ proposals }, { status: 200 });
  } catch (error) {
    return buildSafeErrorResponse(error);
  }
}

// POST /api/badges/proposals : permet a un joueur de proposer un badge en debut de match
export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    assertTrustedMutationOrigin(request);
    const bucketKey = getHashedRequestClientKey(request, "badge-proposal");
    const rateDecision = await checkServerRateLimit({
      bucketKey,
      maxAttempts: 10,
      windowSeconds: 300,
      blockSeconds: 300,
    });
    if (!rateDecision.allowed) {
      return NextResponse.json(
        { error: "Trop de propositions envoyées. Réessaie dans quelques minutes." },
        { status: 429 },
      );
    }

    const rawBody: unknown = await request.json();
    const parsed = createProposalSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            "Renseigne un nom de badge (2–50 car.) et comment le débloquer (4–200 car.).",
        },
        { status: 400 },
      );
    }

    const account = await getClubAccountFromCookie();
    let resolvedAuthor = "Joueur";
    if (account !== null && account.pseudo.length > 0) {
      resolvedAuthor = `@${account.pseudo}`;
    } else if (
      parsed.data.authorLabel !== undefined &&
      parsed.data.authorLabel.trim().length > 0
    ) {
      resolvedAuthor = sanitizePlainName(parsed.data.authorLabel);
    }

    const cleanName = sanitizePlainName(parsed.data.badgeName);
    const cleanCondition = sanitizePlainName(parsed.data.conditionText);
    let cleanContext = "Début de match";
    if (
      parsed.data.contextLabel !== undefined &&
      parsed.data.contextLabel.trim().length > 0
    ) {
      cleanContext = sanitizePlainName(parsed.data.contextLabel);
    }

    const entry: BadgeProposalRecord = {
      id: `bp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      badgeName: cleanName,
      conditionText: cleanCondition,
      authorLabel: resolvedAuthor,
      contextLabel: cleanContext,
      status: "pending",
      createdAt: new Date().toISOString(),
    };

    const existing = await loadProposals();
    const persisted = await saveProposals([entry, ...existing]);

    return NextResponse.json(
      { proposal: entry, persisted },
      { status: 201 },
    );
  } catch (error) {
    return buildSafeErrorResponse(error);
  }
}

// PATCH /api/badges/proposals : moderation admin (valider / refuser une idee de badge)
export async function PATCH(request: NextRequest): Promise<NextResponse> {
  try {
    assertTrustedMutationOrigin(request);
    await requireAdmin();

    const rawBody: unknown = await request.json();
    const parsed = patchProposalSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Paramètres de modération invalides." },
        { status: 400 },
      );
    }

    const existing = await loadProposals();
    const updated = existing.map((item) => {
      if (item.id === parsed.data.proposalId) {
        return { ...item, status: parsed.data.status };
      }
      return item;
    });

    const persisted = await saveProposals(updated);
    return NextResponse.json({ proposals: updated, persisted }, { status: 200 });
  } catch (error) {
    return buildSafeErrorResponse(error);
  }
}
