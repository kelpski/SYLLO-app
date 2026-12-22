"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { Database, SylloClient } from "@syllo/database";
import { getPublicSupabaseEnv } from "../env";

let browserClient: SylloClient | null = null;

/** Browser Supabase client (singleton). Returns null when Supabase is not configured. */
export function getSupabaseBrowserClient(): SylloClient | null {
  if (browserClient) return browserClient;
  const env = getPublicSupabaseEnv();
  if (!env) return null;
  browserClient = createBrowserClient<Database>(env.url, env.anonKey);
  return browserClient;
}
