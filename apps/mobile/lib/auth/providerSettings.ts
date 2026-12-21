/** Pure parsing of Supabase `GET /auth/v1/settings` (no RN imports — unit tested). */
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
