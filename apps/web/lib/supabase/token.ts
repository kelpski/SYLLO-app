import "server-only";

import { createClient } from "@supabase/supabase-js";
import type { Database, SylloClient } from "@syllo/database";
import { getPublicSupabaseEnv } from "../env";

const NO_SESSION = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } as const;

/** Anonymous client with no persisted session (e.g. re-verifying a password). */
export function createEphemeralAnonClient(): SylloClient {
  const env = getPublicSupabaseEnv();
  if (!env) throw new Error("Supabase is not configured");
  return createClient<Database>(env.url, env.anonKey, { auth: NO_SESSION });
}

/** Client acting as the user identified by `accessToken` (mobile bearer requests; RLS applies). */
export function createClientForAccessToken(accessToken: string): SylloClient {
  const env = getPublicSupabaseEnv();
  if (!env) throw new Error("Supabase is not configured");
  return createClient<Database>(env.url, env.anonKey, {
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
    auth: NO_SESSION,
  });
}
