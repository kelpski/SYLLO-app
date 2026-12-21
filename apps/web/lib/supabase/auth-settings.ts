import "server-only";

import { OAUTH_PROVIDERS, type OAuthProvider } from "@syllo/auth";
import { getPublicSupabaseEnv } from "../env";

export type ProviderAvailability = "enabled" | "disabled" | "unknown";

export interface AuthSettings {
  providers: Record<OAuthProvider, ProviderAvailability>;
  signupDisabled: boolean;
}

/**
 * Reads the public Supabase Auth settings (`GET /auth/v1/settings`) so the UI can honestly show
 * which OAuth providers are configured. Cached for 60 s. Returns "unknown" on failure: the
 * button stays usable and a provider error is handled on the callback.
 */
export async function getAuthSettings(): Promise<AuthSettings> {
  const unknown: AuthSettings = {
    providers: Object.fromEntries(OAUTH_PROVIDERS.map((p) => [p, "unknown"])) as AuthSettings["providers"],
    signupDisabled: false,
  };
  const env = getPublicSupabaseEnv();
  if (!env) {
    return { ...unknown, providers: Object.fromEntries(OAUTH_PROVIDERS.map((p) => [p, "disabled"])) as AuthSettings["providers"] };
  }
  try {
    const res = await fetch(new URL("/auth/v1/settings", env.url), {
      headers: { apikey: env.anonKey },
      next: { revalidate: 60 },
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return unknown;
    const json = (await res.json()) as { external?: Record<string, boolean>; disable_signup?: boolean };
    const providers = Object.fromEntries(
      OAUTH_PROVIDERS.map((p) => [p, json.external?.[p] === true ? "enabled" : json.external ? "disabled" : "unknown"]),
    ) as AuthSettings["providers"];
    return { providers, signupDisabled: json.disable_signup === true };
  } catch {
    return unknown;
  }
}
