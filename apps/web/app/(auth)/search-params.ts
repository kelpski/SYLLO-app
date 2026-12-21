/** Notices that may be shown on the sign-in page via `?error=` / `?notice=` (allow-list). */
export const SIGN_IN_ERRORS: Record<string, string> = {
  link_expired: "auth.errors.linkExpired",
  callback_failed: "auth.callback.failed",
  provider_not_configured: "auth.errors.providerNotConfigured",
  session_expired: "auth.signIn.sessionExpired",
};

export const SIGN_IN_NOTICES: Record<string, string> = {
  signed_out: "auth.signIn.signedOut",
  account_deleted: "auth.signIn.accountDeleted",
};

export function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}
