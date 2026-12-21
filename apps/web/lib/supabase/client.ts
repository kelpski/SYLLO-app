"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getPublicSupabaseEnv } from "../env";

// TODO(stage2): type with `Database` from @syllo/database.
let browserClient: SupabaseClient | null = null;

/** Browser Supabase client (singleton). Returns null when Supabase is not configured. */
export function getSupabaseBrowserClient(): SupabaseClient | null {
  if (browserClient) return browserClient;
  const env = getPublicSupabaseEnv();
  if (!env) return null;
  browserClient = createBrowserClient(env.url, env.anonKey);
  return browserClient;
}
