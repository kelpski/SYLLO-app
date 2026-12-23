/** Pure scheduling helper for `/planning/recalculate` → `nextChangeAt`. */
/** Delay until the next server-side recalculation (null = none; clamped to [1 min, 12 h]). */
export function recalcDelayMs(nextChangeAt: string | null, now = Date.now()): number | null {
  if (!nextChangeAt) return null;
  const t = Date.parse(nextChangeAt);
  if (Number.isNaN(t)) return null;
  return Math.min(12 * 3_600_000, Math.max(60_000, t - now + 5_000));
}
