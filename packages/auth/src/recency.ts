/**
 * Re-authentication recency, used to protect destructive actions (account deletion, password
 * change). Supabase access tokens carry an `amr` claim listing how and when the user
 * authenticated; refreshing a token does not change those timestamps.
 */
export const DEFAULT_REAUTH_MAX_AGE_SECONDS = 10 * 60;

type AmrClaim = ReadonlyArray<{ method?: string; timestamp?: number } | string> | undefined | null;

export interface ClaimsWithAmr {
  amr?: AmrClaim;
}

/** Latest authentication time (seconds since epoch) found in the `amr` claim, or null. */
export function lastAuthenticatedAt(claims: ClaimsWithAmr | null | undefined): number | null {
  const amr = claims?.amr;
  if (!Array.isArray(amr)) return null;
  let latest: number | null = null;
  for (const entry of amr) {
    if (entry && typeof entry === "object" && typeof entry.timestamp === "number") {
      latest = latest === null ? entry.timestamp : Math.max(latest, entry.timestamp);
    }
  }
  return latest;
}

export function isRecentlyAuthenticated(
  claims: ClaimsWithAmr | null | undefined,
  now: Date,
  maxAgeSeconds: number = DEFAULT_REAUTH_MAX_AGE_SECONDS,
): boolean {
  const at = lastAuthenticatedAt(claims);
  if (at === null) return false;
  const ageSeconds = now.getTime() / 1000 - at;
  // Allow a little clock skew into the future.
  return ageSeconds <= maxAgeSeconds && ageSeconds >= -60;
}
