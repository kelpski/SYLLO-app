/**
 * Maps Supabase Auth errors to user-facing i18n keys. Pure.
 * Supabase returns `code` (e.g. "invalid_credentials") on recent servers; older ones only
 * a message, so both are checked.
 */
export type AuthErrorKey =
  | "authError.invalidCredentials"
  | "authError.emailNotConfirmed"
  | "authError.userExists"
  | "authError.weakPassword"
  | "authError.rateLimited"
  | "authError.signupDisabled"
  | "authError.providerDisabled"
  | "authError.network"
  | "authError.sessionExpired"
  | "authError.linkInvalid"
  | "authError.cancelled"
  | "authError.notConfigured"
  | "authError.unknown";

export interface AuthErrorLike {
  name?: string;
  message?: string;
  code?: string;
  status?: number;
}

export function authErrorKey(error: unknown): AuthErrorKey {
  if (!error || typeof error !== "object") return "authError.unknown";
  const e = error as AuthErrorLike;
  const code = e.code ?? "";
  const msg = (e.message ?? "").toLowerCase();

  if (code === "ERR_REQUEST_CANCELED" || code === "cancelled") return "authError.cancelled";
  if (code === "invalid_credentials" || msg.includes("invalid login credentials")) return "authError.invalidCredentials";
  if (code === "email_not_confirmed" || msg.includes("email not confirmed")) return "authError.emailNotConfirmed";
  if (code === "user_already_exists" || code === "email_exists" || msg.includes("already registered")) return "authError.userExists";
  if (code === "weak_password" || msg.includes("password should")) return "authError.weakPassword";
  if (code.startsWith("over_") || e.status === 429 || msg.includes("rate limit")) return "authError.rateLimited";
  if (code === "signup_disabled" || msg.includes("signups not allowed")) return "authError.signupDisabled";
  if (code === "provider_disabled" || msg.includes("provider is not enabled") || msg.includes("unsupported provider"))
    return "authError.providerDisabled";
  if (code === "flow_state_not_found" || code === "flow_state_expired" || code === "otp_expired" || code === "bad_code_verifier")
    return "authError.linkInvalid";
  if (code === "session_not_found" || code === "refresh_token_not_found" || code === "session_expired")
    return "authError.sessionExpired";
  if (e.name === "AuthRetryableFetchError" || msg.includes("network request failed") || msg.includes("failed to fetch"))
    return "authError.network";
  return "authError.unknown";
}
