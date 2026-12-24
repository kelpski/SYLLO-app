/**
 * RRULE helpers for recurring_events (local wall-clock series), backed by @syllo/utils
 * recurrence (RFC 5545 subset: DAILY/WEEKLY/MONTHLY, INTERVAL, BYDAY, BYMONTHDAY, COUNT, UNTIL).
 */
import { expandRecurrence, parseRRule as parseRule, type IsoWeekday } from "@syllo/utils";
import type { IsoDate } from "../time";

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

/** Parses a rule for the editors; null when it is not something Zerrlo can expand. */
export function parseRRule(rule: string): ParsedRRule | null {
  try {
    const r = parseRule(rule);
    const until = r.until instanceof Date ? r.until.toISOString().slice(0, 10) : (r.until ?? null);
    const byDay = r.byDay?.filter((d) => d.ordinal === undefined).map((d) => d.weekday as number) ?? [];
    return { freq: r.freq, interval: Math.max(1, r.interval ?? 1), byDay: byDay.length ? byDay : null, count: r.count ?? null, until };
  } catch {
    return null;
  }
}

export function buildWeeklyRRule(days: number[], interval = 1): string {
  const codes = [...new Set(days)].sort().map(weekdayToCode).join(",");
  return `FREQ=WEEKLY${interval > 1 ? `;INTERVAL=${interval}` : ""};BYDAY=${codes}`;
}

/**
 * Local dates on which a series occurs within [rangeFrom, rangeTo] (inclusive).
 * `startsOn` is the series' first date; `untilDate` and `excluded` come from the row.
 * Dates are expanded in UTC at noon, so no time zone can shift a day.
 */
export function expandOccurrenceDates(
  rule: string,
  startsOn: IsoDate,
  rangeFrom: IsoDate,
  rangeTo: IsoDate,
  options: { untilDate?: IsoDate | null; excluded?: readonly IsoDate[]; maxOccurrences?: number } = {},
): IsoDate[] {
  if (!parseRRule(rule)) return [];
  try {
    const occurrences = expandRecurrence(
      { startDate: startsOn, startTime: "12:00", durationMinutes: 1, rule, exdates: [...(options.excluded ?? [])] },
      new Date(`${rangeFrom}T00:00:00Z`),
      new Date(`${rangeTo}T23:59:59Z`),
      "UTC",
    );
    const until = options.untilDate ?? null;
    return occurrences
      .map((o) => o.date as string)
      .filter((d) => d >= rangeFrom && d <= rangeTo && (!until || d <= until))
      .slice(0, options.maxOccurrences ?? 2000);
  } catch {
    return [];
  }
}

export type { IsoWeekday };
