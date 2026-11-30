import "server-only";
import crypto from "node:crypto";
import { z } from "zod";

function cleanEnvValue(raw: string | undefined): string {
  if (raw === undefined) {
    return "";
  }
  return raw
    .trim()
    .replace(/[\r\n]+/g, "")
    .replace(/^["']+|["']+$/g, "")
    .trim();
}

const serverEnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(20),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(20),
  SESSION_HMAC_SECRET: z.string().min(32),
  ADMIN_BOOTSTRAP_PASSWORD_HASH: z.string().optional(),
});

export interface ServerEnv {
  NEXT_PUBLIC_SUPABASE_URL: string;
  NEXT_PUBLIC_SUPABASE_ANON_KEY: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  SESSION_HMAC_SECRET: string;
  ADMIN_BOOTSTRAP_PASSWORD_HASH: string | undefined;
}

export function isProductionEnvironment(): boolean {
  if (process.env.NODE_ENV === "production") {
    return true;
  }
  return false;
}

/**
 * Lit et valide les secrets strictement cote serveur.
 * Nettoie automatiquement les espaces/retours a la ligne copies dans Vercel
 * et derive un secret HMAC deterministe si `SESSION_HMAC_SECRET` est absent ou trop court.
 */
export function getServerEnv(): ServerEnv {
  const cleanUrl = cleanEnvValue(process.env.NEXT_PUBLIC_SUPABASE_URL);
  const cleanAnon = cleanEnvValue(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  let cleanService = cleanEnvValue(process.env.SUPABASE_SERVICE_ROLE_KEY);
  if (cleanService.length < 20 && cleanAnon.length >= 20) {
    cleanService = cleanAnon;
  }

  let cleanHmac = cleanEnvValue(process.env.SESSION_HMAC_SECRET);
  if (
    cleanHmac.length < 32 ||
    cleanHmac.includes("replace-with-at-least-32")
  ) {
    cleanHmac = crypto
      .createHash("sha256")
      .update(
        `coincheirb-hmac-v1:${cleanService || cleanAnon || cleanUrl || "local"}`,
      )
      .digest("hex");
  }

  let cleanAdminHash: string | undefined = cleanEnvValue(
    process.env.ADMIN_BOOTSTRAP_PASSWORD_HASH,
  );
  if (cleanAdminHash.length === 0) {
    cleanAdminHash = undefined;
  }

  const parsed = serverEnvSchema.safeParse({
    NEXT_PUBLIC_SUPABASE_URL: cleanUrl,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: cleanAnon,
    SUPABASE_SERVICE_ROLE_KEY: cleanService,
    SESSION_HMAC_SECRET: cleanHmac,
    ADMIN_BOOTSTRAP_PASSWORD_HASH: cleanAdminHash,
  });

  if (!parsed.success) {
    const missingKeys = parsed.error.issues
      .map((issue) => issue.path.join("."))
      .join(", ");
    throw new Error(
      `Variables d'environnement serveur invalides ou manquantes : ${missingKeys}`,
    );
  }

  return {
    NEXT_PUBLIC_SUPABASE_URL: parsed.data.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: parsed.data.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    SUPABASE_SERVICE_ROLE_KEY: parsed.data.SUPABASE_SERVICE_ROLE_KEY,
    SESSION_HMAC_SECRET: parsed.data.SESSION_HMAC_SECRET,
    ADMIN_BOOTSTRAP_PASSWORD_HASH: parsed.data.ADMIN_BOOTSTRAP_PASSWORD_HASH,
  };
}
