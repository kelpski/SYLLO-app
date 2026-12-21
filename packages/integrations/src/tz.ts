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
  const off1 = tzOffset(timeZone, new Date(utcGuess));
  if (Number.isNaN(off1)) throw new RangeError(`Unknown time zone ${timeZone}`);
  let ts = utcGuess - off1 * 60_000;
  const off2 = tzOffset(timeZone, new Date(ts));
  if (off2 !== off1) {
    const alt = utcGuess - off2 * 60_000;
    // Overlap: both valid → prefer the earlier instant. Gap: neither maps back → use the later offset.
    const altValid = tzOffset(timeZone, new Date(alt)) === off2;
    const tsValid = tzOffset(timeZone, new Date(ts)) === off1;
    if (altValid && tsValid) ts = Math.min(ts, alt);
    else if (altValid) ts = alt;
    else ts = utcGuess - Math.min(off1, off2) * 60_000;
  }
  return new Date(ts);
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
