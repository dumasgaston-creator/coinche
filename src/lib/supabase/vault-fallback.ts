import "server-only";
import crypto from "node:crypto";
import { resolveServerHmacSecret } from "@/lib/auth/session";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

const VAULT_BUCKET_NAME = "coincheirb-vault";
const ACCOUNTS_SNAPSHOT_VAULT_ID = "club-accounts-vault";

function encryptAccountsVaultPayload(
  records: StoredClubAccountRecord[],
): string {
  const key = crypto
    .createHash("sha256")
    .update(resolveServerHmacSecret())
    .digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const plaintext = Buffer.from(JSON.stringify(records), "utf8");
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString("base64url")}.${authTag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

function decryptAccountsVaultPayload(
  ciphertext: string,
): StoredClubAccountRecord[] | null {
  try {
    const parts = ciphertext.split(".");
    if (parts.length !== 3) {
      return null;
    }
    const iv = Buffer.from(parts[0] ?? "", "base64url");
    const authTag = Buffer.from(parts[1] ?? "", "base64url");
    const encrypted = Buffer.from(parts[2] ?? "", "base64url");
    const key = crypto
      .createHash("sha256")
      .update(resolveServerHmacSecret())
      .digest();
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([
      decipher.update(encrypted),
      decipher.final(),
    ]);
    const parsed: unknown = JSON.parse(decrypted.toString("utf8"));
    if (Array.isArray(parsed)) {
      return parsed as StoredClubAccountRecord[];
    }
    return null;
  } catch {
    return null;
  }
}

export interface StoredClubAccountRecord {
  id: string;
  pseudo: string;
  normalizedPseudo: string;
  firstName: string;
  passwordHash: string;
  schoolYear: string;
  createdAt: string;
}

export interface ResilientSnapshotRow {
  id: string;
  revision: number;
  state_json: unknown;
  last_event_json: unknown;
  updated_at: string;
}

interface VaultFallbackGlobalStore {
  clubAccountsByNorm: Map<string, StoredClubAccountRecord>;
  snapshotsById: Map<string, ResilientSnapshotRow>;
}

const vaultGlobalSymbol = Symbol.for("coincheirb.vaultFallbackStore");

function getVaultGlobalStore(): VaultFallbackGlobalStore {
  const g = globalThis as Record<symbol, VaultFallbackGlobalStore | undefined>;
  const existing = g[vaultGlobalSymbol];
  if (existing !== undefined) {
    return existing;
  }
  const created: VaultFallbackGlobalStore = {
    clubAccountsByNorm: new Map<string, StoredClubAccountRecord>(),
    snapshotsById: new Map<string, ResilientSnapshotRow>(),
  };
  g[vaultGlobalSymbol] = created;
  return created;
}

const vaultStore = getVaultGlobalStore();
const memoryClubAccountsByNorm = vaultStore.clubAccountsByNorm;
const memorySnapshotsById = vaultStore.snapshotsById;
let bucketInitialized = false;

export function isSupabaseBackendConfigured(): boolean {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim();
  const anon = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "").trim();
  const service = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();

  if (url.length < 16 || url.includes("your-project-ref")) {
    return false;
  }
  if (service.length < 20 && anon.length < 20) {
    return false;
  }
  return true;
}

async function ensureVaultStorageBucket(): Promise<void> {
  if (bucketInitialized || !isSupabaseBackendConfigured()) {
    return;
  }
  try {
    const adminClient = createSupabaseAdminClient();
    await adminClient.storage.createBucket(VAULT_BUCKET_NAME, {
      public: false,
    });
    bucketInitialized = true;
  } catch {
    bucketInitialized = true;
  }
}

async function readStorageJsonFile<T>(fileName: string): Promise<T | null> {
  if (!isSupabaseBackendConfigured()) {
    return null;
  }
  try {
    await ensureVaultStorageBucket();
    const adminClient = createSupabaseAdminClient();
    const { data, error } = await adminClient.storage
      .from(VAULT_BUCKET_NAME)
      .download(fileName);
    if (error !== null || data === null) {
      return null;
    }
    const text = await data.text();
    if (text.trim().length === 0) {
      return null;
    }
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

async function writeStorageJsonFile<T>(
  fileName: string,
  payload: T,
): Promise<boolean> {
  if (!isSupabaseBackendConfigured()) {
    return false;
  }
  try {
    await ensureVaultStorageBucket();
    const adminClient = createSupabaseAdminClient();
    const bodyBuffer = Buffer.from(JSON.stringify(payload), "utf8");
    const { error } = await adminClient.storage
      .from(VAULT_BUCKET_NAME)
      .upload(fileName, bodyBuffer, {
        upsert: true,
        contentType: "application/json",
      });
    return error === null;
  } catch {
    return false;
  }
}

async function loadAccountsFromStorageFallback(): Promise<
  StoredClubAccountRecord[]
> {
  if (isSupabaseBackendConfigured()) {
    try {
      const adminClient = createSupabaseAdminClient();
      const { data, error } = await adminClient
        .from("tournament_live_snapshots")
        .select("state_json")
        .eq("id", ACCOUNTS_SNAPSHOT_VAULT_ID)
        .maybeSingle();

      if (error === null && data !== null) {
        const stateObj = (data as { state_json?: { ciphertext?: string } })
          .state_json;
        if (stateObj && typeof stateObj.ciphertext === "string") {
          const decrypted = decryptAccountsVaultPayload(stateObj.ciphertext);
          if (decrypted !== null) {
            for (const item of decrypted) {
              if (
                item &&
                typeof item.normalizedPseudo === "string" &&
                typeof item.id === "string"
              ) {
                memoryClubAccountsByNorm.set(item.normalizedPseudo, item);
              }
            }
            return Array.from(memoryClubAccountsByNorm.values());
          }
        }
      }
    } catch {
      // Ignore
    }
  }

  const stored = await readStorageJsonFile<StoredClubAccountRecord[]>(
    "club-accounts.json",
  );
  if (Array.isArray(stored)) {
    for (const item of stored) {
      if (
        item &&
        typeof item.normalizedPseudo === "string" &&
        typeof item.id === "string"
      ) {
        memoryClubAccountsByNorm.set(item.normalizedPseudo, item);
      }
    }
    return Array.from(memoryClubAccountsByNorm.values());
  }

  if (isSupabaseBackendConfigured()) {
    try {
      const adminClient = createSupabaseAdminClient();
      const { data: usersPage } = await adminClient.auth.admin.listUsers({
        page: 1,
        perPage: 200,
      });
      const users = usersPage?.users ?? [];
      for (const u of users) {
        const meta = u.user_metadata as
          | { coincheirbAccount?: StoredClubAccountRecord }
          | undefined;
        const acc = meta?.coincheirbAccount;
        if (
          acc &&
          typeof acc.normalizedPseudo === "string" &&
          typeof acc.id === "string"
        ) {
          memoryClubAccountsByNorm.set(acc.normalizedPseudo, acc);
        }
      }
    } catch {
      // Ignore
    }
  }

  return Array.from(memoryClubAccountsByNorm.values());
}

async function saveAccountsToStorageFallback(): Promise<boolean> {
  const all = Array.from(memoryClubAccountsByNorm.values());
  let savedInSnapshot = false;

  if (isSupabaseBackendConfigured()) {
    try {
      const adminClient = createSupabaseAdminClient();
      const ciphertext = encryptAccountsVaultPayload(all);
      const { error } = await adminClient
        .from("tournament_live_snapshots")
        .upsert(
          {
            id: ACCOUNTS_SNAPSHOT_VAULT_ID,
            revision: Date.now(),
            state_json: { ciphertext },
            last_event_json: null,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "id" },
        );
      if (error === null) {
        savedInSnapshot = true;
      }
    } catch {
      // Ignore
    }
  }

  const savedInBucket = await writeStorageJsonFile("club-accounts.json", all);
  return savedInSnapshot || savedInBucket;
}

/**
 * Lit tous les comptes (et passkeys) depuis `public.club_accounts` (Tier 1),
 * ou bascule automatiquement sur Supabase Storage `coincheirb-vault/club-accounts.json` (Tier 2)
 * puis la memoire serveur (Tier 3) si la table SQL n'a pas encore ete creee.
 */
export async function loadAllClubAccountsResilient(): Promise<
  StoredClubAccountRecord[]
> {
  if (isSupabaseBackendConfigured()) {
    try {
      const adminClient = createSupabaseAdminClient();
      const { data, error } = await adminClient
        .from("club_accounts")
        .select(
          "id, pseudo, normalized_pseudo, first_name, password_hash, school_year, created_at",
        )
        .order("created_at", { ascending: false })
        .limit(400);

      if (error === null && Array.isArray(data)) {
        const list: StoredClubAccountRecord[] = [];
        for (const rawRow of data) {
          const row = rawRow as {
            id: string;
            pseudo: string;
            normalized_pseudo: string;
            first_name: string;
            password_hash: string;
            school_year: string;
            created_at: string;
          };
          const rec: StoredClubAccountRecord = {
            id: row.id,
            pseudo: row.pseudo,
            normalizedPseudo: row.normalized_pseudo,
            firstName: row.first_name,
            passwordHash: row.password_hash,
            schoolYear: row.school_year,
            createdAt: row.created_at,
          };
          memoryClubAccountsByNorm.set(rec.normalizedPseudo, rec);
          list.push(rec);
        }
        return list;
      }
    } catch {
      // Bascule automatique sur Supabase Storage
    }
  }

  return loadAccountsFromStorageFallback();
}

export async function findClubAccountResilient(
  normalizedPseudo: string,
): Promise<StoredClubAccountRecord | null> {
  if (isSupabaseBackendConfigured()) {
    try {
      const adminClient = createSupabaseAdminClient();
      const { data, error } = await adminClient
        .from("club_accounts")
        .select(
          "id, pseudo, normalized_pseudo, first_name, password_hash, school_year, created_at",
        )
        .eq("normalized_pseudo", normalizedPseudo)
        .maybeSingle();

      if (error === null) {
        if (data !== null) {
          const row = data as {
            id: string;
            pseudo: string;
            normalized_pseudo: string;
            first_name: string;
            password_hash: string;
            school_year: string;
            created_at: string;
          };
          const rec: StoredClubAccountRecord = {
            id: row.id,
            pseudo: row.pseudo,
            normalizedPseudo: row.normalized_pseudo,
            firstName: row.first_name,
            passwordHash: row.password_hash,
            schoolYear: row.school_year,
            createdAt: row.created_at,
          };
          memoryClubAccountsByNorm.set(rec.normalizedPseudo, rec);
          return rec;
        }
        return null;
      }
    } catch {
      // Bascule sur Storage fallback
    }
  }

  await loadAccountsFromStorageFallback();
  return memoryClubAccountsByNorm.get(normalizedPseudo) ?? null;
}

export async function upsertClubAccountResilient(
  record: StoredClubAccountRecord,
): Promise<{ persistedToSupabase: boolean }> {
  memoryClubAccountsByNorm.set(record.normalizedPseudo, record);

  if (isSupabaseBackendConfigured()) {
    try {
      const adminClient = createSupabaseAdminClient();
      const { error } = await adminClient.from("club_accounts").upsert(
        {
          id: record.id,
          pseudo: record.pseudo,
          normalized_pseudo: record.normalizedPseudo,
          first_name: record.firstName,
          password_hash: record.passwordHash,
          school_year: record.schoolYear,
          created_at: record.createdAt,
        },
        { onConflict: "normalized_pseudo" },
      );

      if (error === null) {
        return { persistedToSupabase: true };
      }
    } catch {
      // Bascule sur Storage fallback
    }

    await loadAccountsFromStorageFallback();
    memoryClubAccountsByNorm.set(record.normalizedPseudo, record);
    const savedStorage = await saveAccountsToStorageFallback();

    let savedInAuthUsers = false;
    try {
      const adminClient = createSupabaseAdminClient();
      const syntheticEmail = `${record.normalizedPseudo.replace(/[^a-z0-9._-]/g, "_")}@club.coincheirb.local`;
      const { error: createAuthErr } = await adminClient.auth.admin.createUser({
        email: syntheticEmail,
        password: record.passwordHash.slice(0, 48),
        email_confirm: true,
        user_metadata: {
          coincheirbAccount: record,
        },
      });
      if (createAuthErr === null) {
        savedInAuthUsers = true;
      }
    } catch {
      // Ignore
    }

    return { persistedToSupabase: savedStorage || savedInAuthUsers };
  }

  return { persistedToSupabase: false };
}

export async function deleteClubAccountByIdResilient(
  accountId: string,
): Promise<void> {
  for (const [key, val] of memoryClubAccountsByNorm.entries()) {
    if (val.id === accountId) {
      memoryClubAccountsByNorm.delete(key);
    }
  }

  if (isSupabaseBackendConfigured()) {
    try {
      const adminClient = createSupabaseAdminClient();
      const { error } = await adminClient
        .from("club_accounts")
        .delete()
        .eq("id", accountId);
      if (error === null) {
        return;
      }
    } catch {
      // Fallback storage
    }

    await loadAccountsFromStorageFallback();
    for (const [key, val] of memoryClubAccountsByNorm.entries()) {
      if (val.id === accountId) {
        memoryClubAccountsByNorm.delete(key);
      }
    }
    await saveAccountsToStorageFallback();
  }
}

export async function updateClubAccountPasswordByIdResilient(
  accountId: string,
  newPasswordHash: string,
): Promise<void> {
  for (const [key, val] of memoryClubAccountsByNorm.entries()) {
    if (val.id === accountId) {
      memoryClubAccountsByNorm.set(key, {
        ...val,
        passwordHash: newPasswordHash,
      });
    }
  }

  if (isSupabaseBackendConfigured()) {
    try {
      const adminClient = createSupabaseAdminClient();
      const { error } = await adminClient
        .from("club_accounts")
        .update({ password_hash: newPasswordHash })
        .eq("id", accountId);
      if (error === null) {
        return;
      }
    } catch {
      // Fallback storage
    }

    await loadAccountsFromStorageFallback();
    for (const [key, val] of memoryClubAccountsByNorm.entries()) {
      if (val.id === accountId) {
        memoryClubAccountsByNorm.set(key, {
          ...val,
          passwordHash: newPasswordHash,
        });
      }
    }
    await saveAccountsToStorageFallback();
  }
}

/**
 * Lecture resiliente d'un snapshot (`active-tournament` ou `casual-annual-season`) :
 * Tier 1 : table SQL `public.tournament_live_snapshots`
 * Tier 2 : bucket Supabase Storage `coincheirb-vault/snapshot-<id>.json`
 * Tier 3 : memoire serveur
 */
export async function readSnapshotRowResilient(
  snapshotId: string,
): Promise<ResilientSnapshotRow | null> {
  if (isSupabaseBackendConfigured()) {
    try {
      const adminClient = createSupabaseAdminClient();
      const { data, error } = await adminClient
        .from("tournament_live_snapshots")
        .select("id, revision, state_json, last_event_json, updated_at")
        .eq("id", snapshotId)
        .maybeSingle();

      if (error === null) {
        if (data !== null) {
          const typed = data as ResilientSnapshotRow;
          memorySnapshotsById.set(snapshotId, typed);
          return typed;
        }
        return null;
      }
    } catch {
      // Bascule sur Storage fallback
    }

    const storageRow = await readStorageJsonFile<ResilientSnapshotRow>(
      `snapshot-${snapshotId}.json`,
    );
    if (storageRow !== null && typeof storageRow.id === "string") {
      memorySnapshotsById.set(snapshotId, storageRow);
      return storageRow;
    }
  }

  return memorySnapshotsById.get(snapshotId) ?? null;
}

/**
 * Ecriture resiliente d'un snapshot (`active-tournament` ou `casual-annual-season`).
 */
export async function writeSnapshotRowResilient(
  row: ResilientSnapshotRow,
): Promise<boolean> {
  memorySnapshotsById.set(row.id, row);

  if (isSupabaseBackendConfigured()) {
    try {
      const adminClient = createSupabaseAdminClient();
      const { error } = await adminClient
        .from("tournament_live_snapshots")
        .upsert(
          {
            id: row.id,
            revision: row.revision,
            state_json: row.state_json,
            last_event_json: row.last_event_json,
            updated_at: row.updated_at,
          },
          { onConflict: "id" },
        );
      if (error === null) {
        return true;
      }
    } catch {
      // Bascule sur Storage fallback
    }

    const savedInStorage = await writeStorageJsonFile(
      `snapshot-${row.id}.json`,
      row,
    );
    return savedInStorage;
  }

  return false;
}
