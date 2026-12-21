import { safeNextPath } from "./redirect";

export const OAUTH_PROVIDERS = ["google", "apple"] as const;
export type OAuthProvider = (typeof OAUTH_PROVIDERS)[number];

export interface OAuthProviderConfig {
  id: OAuthProvider;
  /** Brand label; not translated. */
  label: string;
  scopes?: string;
  queryParams?: Record<string, string>;
}

export const OAUTH_PROVIDER_CONFIG: Readonly<Record<OAuthProvider, OAuthProviderConfig>> = {
  google: {
    id: "google",
    label: "Google",
    scopes: "openid email profile",
    queryParams: { prompt: "select_account" },
  },
  apple: {
    id: "apple",
    label: "Apple",
    scopes: "name email",
  },
};

export function isOAuthProvider(value: unknown): value is OAuthProvider {
  return typeof value === "string" && (OAUTH_PROVIDERS as readonly string[]).includes(value);
}

/** Builds the URL Supabase should redirect back to after an OAuth or email-link flow. */
export function buildAuthCallbackUrl(siteUrl: string, next?: string | null, callbackPath = "/auth/callback"): string {
  const url = new URL(callbackPath, siteUrl);
  const safe = safeNextPath(next ?? undefined);
  url.searchParams.set("next", safe);
  return url.toString();
}

/**
 * Supabase returns provider-disabled errors either as `provider_disabled` or as a
 * `validation_failed` with "Unsupported provider" in the message.
 */
export function isProviderDisabledError(error: { code?: string | null; message?: string | null } | null | undefined): boolean {
  if (!error) return false;
  if (error.code === "provider_disabled" || error.code === "oauth_provider_not_supported") return true;
  const message = (error.message ?? "").toLowerCase();
  return message.includes("provider is not enabled") || message.includes("unsupported provider");
}
