import "server-only";

import { createClient } from "@supabase/supabase-js";
import type { Database, SylloClient } from "@syllo/database";
import { getPublicSupabaseEnv } from "../env";
import { getServiceRoleKey } from "../env.server";


/**
 * Service-role client. BYPASSES ROW LEVEL SECURITY — use only for privileged server work
 * (account deletion, webhooks, cron) and always scope queries to a verified user id.
 * Returns null when SUPABASE_SERVICE_ROLE_KEY is not configured.
 */
export function getSupabaseAdminClient(): SylloClient | null {
  const env = getPublicSupabaseEnv();
  const key = getServiceRoleKey();
  if (!env || !key) return null;
  return createClient<Database>(env.url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
