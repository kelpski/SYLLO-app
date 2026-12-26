import "server-only";

import { createServerClient } from "@supabase/ssr";
import type { Database, SylloClient } from "@syllo/database";
import {
  ApiError,
  createApi,
  createLogger,
  MemoryRateLimiter,
  PostgresRateLimiter,
  userFromClaims,
  type ConsumeRateLimitRow,
  type ErrorReporter,
  type RateLimiter,
  type ResolvedSession,
} from "@syllo/api";
import { bearerTokenFromHeaders } from "@syllo/auth";
import { cookies } from "next/headers";
import { getPublicSupabaseEnv, getSiteUrl } from "../env";
import { getCronSecret, getServiceRoleKey } from "../env.server";
import { getSupabaseAdminClient } from "../supabase/admin";
import { createClientForAccessToken } from "../supabase/token";

export type ApiSupabaseClient = SylloClient;

/**
 * Forwards error logs to Sentry when NEXT_PUBLIC_SENTRY_DSN is set. Fields are already redacted by
 * the logger; Sentry's beforeSend (lib/monitoring/scrub.ts) scrubs the event again.
 */
const sentryReporter: ErrorReporter = ({ message, fields, error }) => {
  if (!process.env.NEXT_PUBLIC_SENTRY_DSN) return;
  void import("@sentry/nextjs")
    .then((Sentry) => {
      const route = typeof fields.route === "string" ? fields.route : undefined;
      Sentry.captureException(error ?? new Error(message), { extra: { ...fields, logMessage: message }, ...(route ? { tags: { route } } : {}) });
    })
    // The error is already in the server log; a missing Sentry chunk must not break the request.
    .catch(() => undefined);
};

export const logger = createLogger({ base: { service: "web-api" }, reporter: sentryReporter });

/**
 * Shared Postgres limiter (`consume_rate_limit`, migration 0016) whenever the service role is
 * configured, so limits hold across serverless instances; in-memory otherwise (local dev) and as
 * the fallback if the database call fails. `SYLLO_RATE_LIMIT_STORE=memory` forces in-memory.
 */
let limiterInstance: RateLimiter | null = null;
const memoryLimiter = new MemoryRateLimiter();

function selectRateLimiter(): RateLimiter {
  if (process.env.SYLLO_RATE_LIMIT_STORE === "memory") return memoryLimiter;
  const admin = getSupabaseAdminClient();
  if (!admin) return memoryLimiter;
  return new PostgresRateLimiter({
    rpc: async (args) => {
      // RETURNS TABLE functions are typed loosely by the generator; the row shape is fixed in 0016.
      const { data, error } = await admin.rpc("consume_rate_limit", args);
      return { data: (data ?? null) as ConsumeRateLimitRow[] | null, error };
    },
    // HMAC key for stored digests: a dedicated secret if set, otherwise the service-role key.
    secret: process.env.RATE_LIMIT_HASH_SECRET?.trim() || getServiceRoleKey(),
    fallback: memoryLimiter,
    onError: (e) => logger.warn("rate_limit.store_unavailable", { code: e.code ?? "unknown" }),
  });
}

/** Process-wide limiter (lazy: env is read at request time, not at build time). */
export const rateLimiter: RateLimiter = {
  consume: (key, rule) => (limiterInstance ??= selectRateLimiter()).consume(key, rule),
};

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
  const supabase = createServerClient<Database>(env.url, env.anonKey, {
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
  // Cookie-authenticated POST/PATCH/DELETE must come from the app itself (CSRF).
  allowedOrigins: () => [getSiteUrl()],
  // Mutating routes without their own limit still get one (per user).
  defaultRateLimit: { limit: 120, windowMs: 60_000 },
});
