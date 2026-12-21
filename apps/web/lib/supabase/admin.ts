import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getPublicSupabaseEnv } from "../env";
import { getServiceRoleKey } from "../env.server";

// TODO(stage2): type with `Database` from @syllo/database.

/**
 * Service-role client. BYPASSES ROW LEVEL SECURITY — use only for privileged server work
 * (account deletion, webhooks, cron) and always scope queries to a verified user id.
 * Returns null when SUPABASE_SERVICE_ROLE_KEY is not configured.
 */
export function getSupabaseAdminClient(): SupabaseClient | null {
  const env = getPublicSupabaseEnv();
  const key = getServiceRoleKey();
  if (!env || !key) return null;
  return createClient(env.url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
