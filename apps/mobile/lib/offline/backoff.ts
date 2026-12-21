/** Exponential backoff with "full jitter" (AWS architecture blog), capped. */
export interface BackoffOptions {
  baseMs?: number;
  maxMs?: number;
  /** Returns [0, 1). Injected for deterministic tests. */
  random?: () => number;
}

export function computeBackoff(attempt: number, opts: BackoffOptions = {}): number {
  const base = opts.baseMs ?? 2_000;
  const max = opts.maxMs ?? 5 * 60_000;
  const random = opts.random ?? Math.random;
  const exp = Math.min(max, base * 2 ** Math.max(0, attempt - 1));
  // Keep at least half the window so retries don't stampede immediately.
  return Math.round(exp / 2 + random() * (exp / 2));
}

/** True when the server row moved past the version the local change was based on. */
export function isVersionConflict(baseVersion: number | null, serverVersion: number | null): boolean {
  if (baseVersion == null || serverVersion == null) return false;
  return serverVersion > baseVersion;
}
