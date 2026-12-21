import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getPublicSupabaseEnv } from "../env";

const NO_SESSION = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } as const;

/** Anonymous client with no persisted session (e.g. re-verifying a password). */
export function createEphemeralAnonClient(): SupabaseClient {
  const env = getPublicSupabaseEnv();
  if (!env) throw new Error("Supabase is not configured");
  return createClient(env.url, env.anonKey, { auth: NO_SESSION });
}

/** Client acting as the user identified by `accessToken` (mobile bearer requests; RLS applies). */
export function createClientForAccessToken(accessToken: string): SupabaseClient {
  const env = getPublicSupabaseEnv();
  if (!env) throw new Error("Supabase is not configured");
  return createClient(env.url, env.anonKey, {
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
    auth: NO_SESSION,
  });
}
