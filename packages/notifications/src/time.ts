/** DST-safe local-time helpers (Intl offsets via @date-fns/tz). */
import { tzOffset } from "@date-fns/tz";

export interface LocalParts {
  date: string; // YYYY-MM-DD
  time: string; // HH:MM
  minutes: number; // minutes since local midnight
  isoWeekday: number; // 1..7
}

const pad = (n: number) => String(n).padStart(2, "0");

export function localParts(instant: Date, timeZone: string): LocalParts {
  const off = tzOffset(timeZone, instant);
  if (Number.isNaN(off)) throw new RangeError(`Unknown time zone ${timeZone}`);
  const l = new Date(instant.getTime() + off * 60_000);
  const wd = l.getUTCDay();
  return {
    date: `${l.getUTCFullYear()}-${pad(l.getUTCMonth() + 1)}-${pad(l.getUTCDate())}`,
    time: `${pad(l.getUTCHours())}:${pad(l.getUTCMinutes())}`,
    minutes: l.getUTCHours() * 60 + l.getUTCMinutes(),
    isoWeekday: wd === 0 ? 7 : wd,
  };
}

export function parseHm(hm: string): number {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(hm);
  if (!m) throw new RangeError(`Invalid time ${hm}`);
  return Number(m[1]) * 60 + Number(m[2]);
}

/**
 * Local wall time → instant. In a DST gap the time is shifted forward by the gap; in an overlap
 * the earlier occurrence is used.
 */
export function zonedInstant(date: string, hm: string, timeZone: string): Date {
  const [y, mo, d] = date.split("-").map(Number) as [number, number, number];
  const mins = parseHm(hm);
  const utcGuess = Date.UTC(y, mo - 1, d, Math.floor(mins / 60), mins % 60);
  // Candidate offsets around the wall time; a candidate is valid if it maps back to itself.
  const offsets = [...new Set([-86_400_000, 0, 86_400_000].map((d) => tzOffset(timeZone, new Date(utcGuess + d))))];
  if (offsets.some((o) => Number.isNaN(o))) throw new RangeError(`Unknown time zone ${timeZone}`);
  const valid = offsets.map((o) => utcGuess - o * 60_000).filter((t, i) => tzOffset(timeZone, new Date(t)) === offsets[i]);
  // Overlap → earliest valid instant; gap → none valid → shift forward by the gap.
  return new Date(valid.length ? Math.min(...valid) : utcGuess - Math.min(...offsets) * 60_000);
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** ISO-8601 week key, e.g. "2026-W52". */
export function isoWeekKey(date: string): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d));
  const wd = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - wd);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((dt.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${dt.getUTCFullYear()}-W${pad(week)}`;
}
