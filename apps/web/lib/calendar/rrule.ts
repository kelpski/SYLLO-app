/**
 * Minimal RFC 5545 RRULE expansion for recurring_events (local wall-clock series).
 * Supports FREQ=DAILY|WEEKLY|MONTHLY, INTERVAL, BYDAY (weekly), COUNT, UNTIL.
 * TODO(stage2B): swap for @syllo/utils recurrence once available.
 */
import { addDays, isoWeekday, type IsoDate } from "../time";

export interface ParsedRRule {
  freq: "DAILY" | "WEEKLY" | "MONTHLY";
  interval: number;
  byDay: number[] | null;
  count: number | null;
  until: IsoDate | null;
}

const DAY_CODES = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"] as const;
export type DayCode = (typeof DAY_CODES)[number];

export function weekdayToCode(isoDay: number): DayCode {
  return DAY_CODES[(isoDay - 1 + 7) % 7]!;
}

export function parseRRule(rule: string): ParsedRRule | null {
  const body = rule.replace(/^RRULE:/i, "").trim();
  const map = new Map<string, string>();
  for (const part of body.split(";")) {
    const [k, v] = part.split("=");
    if (k && v) map.set(k.toUpperCase(), v.toUpperCase());
  }
  const freq = map.get("FREQ");
  if (freq !== "DAILY" && freq !== "WEEKLY" && freq !== "MONTHLY") return null;
  const interval = Math.max(1, Number(map.get("INTERVAL") ?? "1") || 1);
  const byDayRaw = map.get("BYDAY");
  const byDay = byDayRaw
    ? byDayRaw
        .split(",")
        .map((c) => DAY_CODES.indexOf(c.slice(-2) as DayCode) + 1)
        .filter((d) => d > 0)
    : null;
  const countRaw = map.get("COUNT");
  const untilRaw = map.get("UNTIL");
  const until = untilRaw && /^\d{8}/.test(untilRaw) ? `${untilRaw.slice(0, 4)}-${untilRaw.slice(4, 6)}-${untilRaw.slice(6, 8)}` : null;
  return { freq, interval, byDay: byDay && byDay.length ? byDay : null, count: countRaw ? Number(countRaw) : null, until };
}

export function buildWeeklyRRule(days: number[], interval = 1): string {
  const codes = [...new Set(days)].sort().map(weekdayToCode).join(",");
  return `FREQ=WEEKLY${interval > 1 ? `;INTERVAL=${interval}` : ""};BYDAY=${codes}`;
}

function daysBetween(a: IsoDate, b: IsoDate): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/**
 * Local dates on which a series occurs within [rangeFrom, rangeTo] (inclusive).
 * `startsOn` is the series' first date; `untilDate` and `excluded` come from the row.
 */
export function expandOccurrenceDates(
  rule: string,
  startsOn: IsoDate,
  rangeFrom: IsoDate,
  rangeTo: IsoDate,
  options: { untilDate?: IsoDate | null; excluded?: readonly IsoDate[]; maxOccurrences?: number } = {},
): IsoDate[] {
  const parsed = parseRRule(rule);
  if (!parsed) return [];
  const excluded = new Set(options.excluded ?? []);
  const until = [parsed.until, options.untilDate].filter(Boolean).sort()[0] ?? null;
  const out: IsoDate[] = [];
  let produced = 0;
  const max = options.maxOccurrences ?? 2000;
  const startDow = isoWeekday(startsOn);
  const weekAnchor = addDays(startsOn, -(startDow - 1)); // Monday of the first week

  for (let d = startsOn, guard = 0; guard < 5000; d = addDays(d, 1), guard++) {
    if (until && d > until) break;
    if (d > rangeTo && (parsed.count === null || produced >= parsed.count)) break;
    if (d > rangeTo && parsed.count === null) break;
    let matches = false;
    if (parsed.freq === "DAILY") {
      matches = daysBetween(startsOn, d) % parsed.interval === 0;
    } else if (parsed.freq === "WEEKLY") {
      const days = parsed.byDay ?? [startDow];
      const weekIndex = Math.floor(daysBetween(weekAnchor, d) / 7);
      matches = days.includes(isoWeekday(d)) && weekIndex % parsed.interval === 0;
    } else {
      const [sy, sm, sd] = startsOn.split("-").map(Number) as [number, number, number];
      const [y, m, dd] = d.split("-").map(Number) as [number, number, number];
      const monthsApart = (y - sy) * 12 + (m - sm);
      matches = dd === sd && monthsApart % parsed.interval === 0;
    }
    if (!matches) continue;
    produced++;
    if (parsed.count !== null && produced > parsed.count) break;
    if (d >= rangeFrom && d <= rangeTo && !excluded.has(d)) out.push(d);
    if (out.length >= max) break;
    if (d > rangeTo) break;
  }
  return out;
}
