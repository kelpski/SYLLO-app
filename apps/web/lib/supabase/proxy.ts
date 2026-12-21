import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { NextRequest, NextResponse } from "next/server";
import type { PublicSupabaseEnv } from "../env";

export const ONBOARDED_COOKIE = "syllo-onb";

export interface ProxySession {
  userId: string | null;
  supabase: SupabaseClient;
}

/**
 * Refreshes the Supabase session inside proxy.ts. `getResponse()` must return the response that
 * will be sent; refreshed cookies are written to it and mirrored onto the request so Server
 * Components rendered for this request see the new tokens.
 */
export async function refreshSession(
  request: NextRequest,
  env: PublicSupabaseEnv,
  onCookies: (cookies: { name: string; value: string; options: object }[], headers: Record<string, string>) => void,
): Promise<ProxySession> {
  const supabase = createServerClient(env.url, env.anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        onCookies(cookiesToSet, headers);
      },
    },
  });

  // getClaims() verifies the JWT (via JWKS for asymmetric keys, or the Auth server) and
  // refreshes an expired access token. Do not run code between client creation and this call.
  const { data, error } = await supabase.auth.getClaims();
  const sub = !error && typeof data?.claims?.sub === "string" ? data.claims.sub : null;
  return { userId: sub, supabase };
}

const MISSING_RELATION_CODES = new Set(["42P01", "PGRST205", "PGRST204", "42703"]);

/**
 * Reads `profiles.onboarding_completed_at`. Returns null (unknown) when the table/column does
 * not exist yet (fresh dev database) or the query fails, so routing never hard-blocks on it.
 */
export async function readOnboardingComplete(supabase: SupabaseClient, userId: string): Promise<boolean | null> {
  // TODO(stage2): use the typed profiles repository from @syllo/database.
  const { data, error } = await supabase
    .from("profiles")
    .select("onboarding_completed_at")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) {
    if (MISSING_RELATION_CODES.has(error.code ?? "")) return null;
    return null;
  }
  if (!data) return false;
  return (data as { onboarding_completed_at: string | null }).onboarding_completed_at !== null;
}

export function applyCookies(
  response: NextResponse,
  cookies: { name: string; value: string; options: object }[],
  headers: Record<string, string>,
): NextResponse {
  for (const { name, value, options } of cookies) response.cookies.set(name, value, options);
  for (const [k, v] of Object.entries(headers)) response.headers.set(k, v);
  return response;
}
