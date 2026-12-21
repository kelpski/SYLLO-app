import "server-only";

import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError, createApi, createLogger, MemoryRateLimiter, userFromClaims, type ResolvedSession } from "@syllo/api";
import { bearerTokenFromHeaders } from "@syllo/auth";
import { cookies } from "next/headers";
import { getPublicSupabaseEnv } from "../env";
import { getCronSecret } from "../env.server";
import { createClientForAccessToken } from "../supabase/token";

// TODO(stage2): replace SupabaseClient with SupabaseClient<Database> from @syllo/database.
export type ApiSupabaseClient = SupabaseClient;

/** Process-wide limiter. TODO(stage2): swap for a shared store (see packages/api rate-limit.ts). */
export const rateLimiter = new MemoryRateLimiter();
export const logger = createLogger({ base: { service: "web-api" } });

/**
 * Resolves the caller of an `/api/v1` request:
 * - `Authorization: Bearer <supabase access token>` (mobile) — verified with `auth.getClaims(token)`;
 * - otherwise the Supabase cookie session (web).
 */
export async function resolveSession(request: Request): Promise<ResolvedSession<ApiSupabaseClient> | null> {
  const env = getPublicSupabaseEnv();
  if (!env) throw new ApiError("requires_configuration", "Supabase is not configured on this server.");

  const bearer = bearerTokenFromHeaders(request.headers);
  if (bearer) {
    const supabase = createClientForAccessToken(bearer);
    const { data, error } = await supabase.auth.getClaims(bearer);
    const user = error ? null : userFromClaims(data?.claims as Record<string, unknown> | undefined);
    if (!user) return null;
    return { user, supabase, accessToken: bearer, via: "bearer" };
  }
  if (request.headers.get("authorization")) return null; // malformed or non-bearer credentials

  const cookieStore = await cookies();
  const supabase = createServerClient(env.url, env.anonKey, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (toSet) => {
        for (const { name, value, options } of toSet) cookieStore.set(name, value, options);
      },
    },
  });
  const { data, error } = await supabase.auth.getClaims();
  const user = error ? null : userFromClaims(data?.claims as Record<string, unknown> | undefined);
  if (!user) return null;
  const { data: sessionData } = await supabase.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  if (!accessToken) return null;
  return { user, supabase, accessToken, via: "cookie" };
}

export const { createHandler } = createApi<ApiSupabaseClient>({
  resolveSession,
  rateLimiter,
  logger,
  cronSecret: getCronSecret,
});
