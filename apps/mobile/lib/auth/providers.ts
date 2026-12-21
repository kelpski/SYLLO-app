/**
 * Which sign-in providers the configured Supabase project actually has enabled.
 * `GET /auth/v1/settings` is public (anon key) and returns `{ external: { google, apple, email, … } }`.
 * We use it to show an honest "not set up on this server" state instead of a button that fails.
 */
import { env } from "../env";
import { parseAuthSettings, UNKNOWN_PROVIDERS, type ProviderAvailability } from "./providerSettings";

export { parseAuthSettings, UNKNOWN_PROVIDERS, type ProviderAvailability };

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
