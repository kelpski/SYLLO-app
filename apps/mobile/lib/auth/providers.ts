/**
 * Which sign-in providers the configured Supabase project actually has enabled.
 * `GET /auth/v1/settings` is public (anon key) and returns `{ external: { google, apple, email, … } }`.
 * We use it to show an honest "not set up on this server" state instead of a button that fails.
 */
import { env } from "../env";

export interface ProviderAvailability {
  email: boolean;
  google: boolean;
  apple: boolean;
  signupDisabled: boolean;
  /** `false` when the settings endpoint could not be reached (offline) — buttons stay enabled. */
  known: boolean;
}

export const UNKNOWN_PROVIDERS: ProviderAvailability = {
  email: true,
  google: true,
  apple: true,
  signupDisabled: false,
  known: false,
};

export function parseAuthSettings(body: unknown): ProviderAvailability {
  if (!body || typeof body !== "object") return UNKNOWN_PROVIDERS;
  const b = body as { external?: Record<string, unknown>; disable_signup?: unknown };
  const ext = b.external ?? {};
  return {
    email: ext.email !== false,
    google: ext.google === true,
    apple: ext.apple === true,
    signupDisabled: b.disable_signup === true,
    known: true,
  };
}

export async function fetchProviderAvailability(signal?: AbortSignal): Promise<ProviderAvailability> {
  if (!env.supabaseUrl || !env.supabaseAnonKey) return { ...UNKNOWN_PROVIDERS, google: false, apple: false, known: true };
  try {
    const res = await fetch(`${env.supabaseUrl}/auth/v1/settings`, {
      headers: { apikey: env.supabaseAnonKey },
      signal,
    });
    if (!res.ok) return UNKNOWN_PROVIDERS;
    return parseAuthSettings(await res.json());
  } catch {
    return UNKNOWN_PROVIDERS;
  }
}
