/**
 * Maps Supabase Auth errors to i18n message keys. Never surface raw provider messages to users:
 * they can reveal whether an email is registered and are not translated.
 */
export type AuthErrorKey =
  | "auth.errors.invalidCredentials"
  | "auth.errors.emailNotConfirmed"
  | "auth.errors.emailTaken"
  | "auth.errors.weakPassword"
  | "auth.errors.samePassword"
  | "auth.errors.rateLimited"
  | "auth.errors.emailRateLimited"
  | "auth.errors.providerNotConfigured"
  | "auth.errors.linkExpired"
  | "auth.errors.signupDisabled"
  | "auth.errors.sessionExpired"
  | "auth.errors.unknown";

export function authErrorKey(error: { code?: string | null; message?: string | null; status?: number | null } | null | undefined): AuthErrorKey {
  if (!error) return "auth.errors.unknown";
  const code = error.code ?? "";
  const message = (error.message ?? "").toLowerCase();
  switch (code) {
    case "invalid_credentials":
      return "auth.errors.invalidCredentials";
    case "email_not_confirmed":
      return "auth.errors.emailNotConfirmed";
    case "user_already_exists":
    case "email_exists":
      return "auth.errors.emailTaken";
    case "weak_password":
      return "auth.errors.weakPassword";
    case "same_password":
      return "auth.errors.samePassword";
    case "over_request_rate_limit":
      return "auth.errors.rateLimited";
    case "over_email_send_rate_limit":
      return "auth.errors.emailRateLimited";
    case "provider_disabled":
    case "oauth_provider_not_supported":
    case "email_provider_disabled":
      return "auth.errors.providerNotConfigured";
    case "otp_expired":
    case "flow_state_expired":
    case "flow_state_not_found":
    case "bad_code_verifier":
      return "auth.errors.linkExpired";
    case "signup_disabled":
      return "auth.errors.signupDisabled";
    case "session_not_found":
    case "session_expired":
    case "refresh_token_not_found":
      return "auth.errors.sessionExpired";
  }
  if (message.includes("invalid login credentials")) return "auth.errors.invalidCredentials";
  if (message.includes("provider is not enabled") || message.includes("unsupported provider")) {
    return "auth.errors.providerNotConfigured";
  }
  if (error.status === 429) return "auth.errors.rateLimited";
  return "auth.errors.unknown";
}
