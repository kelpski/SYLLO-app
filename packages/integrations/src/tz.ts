/** Minimal DST-safe wall-time ↔ instant helpers. */
import { tzOffset } from "@date-fns/tz";

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/**
 * Converts a wall-clock time in `timeZone` to an instant. DST gap (e.g. 03:30 on the spring-forward
 * day in Europe/Riga) → shifted forward by the gap; DST overlap → the earlier (first) occurrence.
 */
export function wallTimeToInstant(
  y: number,
  mo: number,
  d: number,
  h: number,
  mi: number,
  s: number,
  timeZone: string,
): Date {
  const utcGuess = Date.UTC(y, mo - 1, d, h, mi, s);
  // Candidate offsets around the wall time; a candidate is valid if it maps back to itself.
  const offsets = [...new Set([-86_400_000, 0, 86_400_000].map((d) => tzOffset(timeZone, new Date(utcGuess + d))))];
  if (offsets.some((o) => Number.isNaN(o))) throw new RangeError(`Unknown time zone ${timeZone}`);
  const valid = offsets.map((o) => utcGuess - o * 60_000).filter((t, i) => tzOffset(timeZone, new Date(t)) === offsets[i]);
  // Overlap → earliest valid instant; gap → none valid → shift forward by the gap.
  return new Date(valid.length ? Math.min(...valid) : utcGuess - Math.min(...offsets) * 60_000);
}

export interface WallParts {
  y: number;
  mo: number;
  d: number;
  h: number;
  mi: number;
  s: number;
  /** ISO weekday 1..7 */
  wd: number;
}

export function instantToWall(date: Date, timeZone: string): WallParts {
  const off = tzOffset(timeZone, date);
  const local = new Date(date.getTime() + off * 60_000);
  const wd = local.getUTCDay();
  return {
    y: local.getUTCFullYear(),
    mo: local.getUTCMonth() + 1,
    d: local.getUTCDate(),
    h: local.getUTCHours(),
    mi: local.getUTCMinutes(),
    s: local.getUTCSeconds(),
    wd: wd === 0 ? 7 : wd,
  };
}

export const pad2 = (n: number) => String(n).padStart(2, "0");
export const isoDate = (y: number, mo: number, d: number) => `${y}-${pad2(mo)}-${pad2(d)}`;

export function addDaysIso(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}
