import "server-only";

import { createServerClient } from "@supabase/ssr";
import type { Database, SylloClient } from "@syllo/database";
import { cookies } from "next/headers";
import { getPublicSupabaseEnv } from "../env";

export type ServerSupabaseClient = SylloClient;

/**
 * Server Supabase client bound to the request cookies (Server Components, Server Actions,
 * Route Handlers). Returns null when Supabase is not configured.
 *
 * In Server Components cookies are read-only; the token refresh is persisted by proxy.ts.
 */
export async function getSupabaseServerClient(): Promise<ServerSupabaseClient | null> {
  const env = getPublicSupabaseEnv();
  if (!env) return null;
  const cookieStore = await cookies();
  return createServerClient<Database>(env.url, env.anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) cookieStore.set(name, value, options);
        } catch {
          // Called from a Server Component: ignore, proxy.ts refreshes the session.
        }
      },
    },
  });
}
