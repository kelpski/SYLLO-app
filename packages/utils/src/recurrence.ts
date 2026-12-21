/**
 * Recurrence expansion for an RFC 5545 RRULE subset, evaluated in LOCAL time.
 *
 * Supported: FREQ=DAILY|WEEKLY|MONTHLY, INTERVAL, BYDAY (incl. ordinal forms such as `2MO` /
 * `-1FR` for MONTHLY), BYMONTHDAY (MONTHLY), WKST, COUNT, UNTIL (date or UTC date-time), and
 * EXDATE (local dates).
 *
 * Every occurrence keeps its wall-clock start time (a weekly 18:00 training stays 18:00 across
 * DST). Occurrence instants are produced with `localDateTimeToInstant`, so a start time that
 * falls into a DST gap is shifted forward and an ambiguous one takes the earlier instant.
 *
 * As in RFC 5545, COUNT counts generated occurrences *before* EXDATE removal, and an
 * occurrence that does not exist in a month (e.g. the 31st) is skipped, not clamped.
 */
import {
  type IsoWeekday,
  type LocalDate,
  type LocalTime,
  addDaysLocal,
  daysInMonth,
  diffDaysLocal,
  isLocalDate,
  localDate,
  localDateParts,
  startOfWeekLocal,
  weekdayOf,
} from "./localDate";
import { addMinutes, localDateTimeToInstant } from "./timezone";

export type RecurrenceFrequency = "DAILY" | "WEEKLY" | "MONTHLY";
export type WeekdayCode = "MO" | "TU" | "WE" | "TH" | "FR" | "SA" | "SU";

export interface ByDay {
  weekday: IsoWeekday;
  /** MONTHLY only: 1 = first, -1 = last, … `undefined` = every such weekday. */
  ordinal?: number;
}

export interface RecurrenceRule {
  freq: RecurrenceFrequency;
  interval?: number;
  byDay?: ByDay[];
  byMonthDay?: number[];
  count?: number;
  /** Inclusive end: a local date, or an exact instant (RRULE `UNTIL=…Z`). */
  until?: LocalDate | Date;
  weekStart?: IsoWeekday;
}

export interface RecurrenceSeries {
  /** First occurrence (DTSTART) as a local date + time. */
  startDate: LocalDate | string;
  startTime: LocalTime;
  durationMinutes: number;
  rule: RecurrenceRule | string;
  /** Local dates whose occurrence is cancelled (EXDATE). */
  exdates?: Array<LocalDate | string>;
}

export interface Occurrence {
  date: LocalDate;
  start: Date;
  end: Date;
  /** 0-based index of this occurrence in the full (pre-EXDATE) series. */
  index: number;
}

const CODE_TO_WEEKDAY: Record<WeekdayCode, IsoWeekday> = { MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6, SU: 7 };

export class RecurrenceParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RecurrenceParseError";
  }
}

/** Parses `"RRULE:FREQ=WEEKLY;BYDAY=MO,WE;COUNT=10"` (prefix optional). */
export function parseRRule(input: string): RecurrenceRule {
  const body = input.trim().replace(/^RRULE:/i, "");
  const rule: Partial<RecurrenceRule> = {};
  for (const part of body.split(";")) {
    if (!part) continue;
    const [rawKey, rawValue = ""] = part.split("=");
    const key = (rawKey ?? "").toUpperCase();
    const value = rawValue.toUpperCase();
    switch (key) {
      case "FREQ":
        if (value !== "DAILY" && value !== "WEEKLY" && value !== "MONTHLY") {
          throw new RecurrenceParseError(`Unsupported FREQ: ${value}`);
        }
        rule.freq = value;
        break;
      case "INTERVAL": {
        const n = Number(value);
        if (!Number.isInteger(n) || n < 1) throw new RecurrenceParseError(`Invalid INTERVAL: ${value}`);
        rule.interval = n;
        break;
      }
      case "COUNT": {
        const n = Number(value);
        if (!Number.isInteger(n) || n < 0) throw new RecurrenceParseError(`Invalid COUNT: ${value}`);
        rule.count = n;
        break;
      }
      case "UNTIL": {
        const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(value);
        if (!m) throw new RecurrenceParseError(`Invalid UNTIL: ${value}`);
        if (m[4] !== undefined) {
          rule.until = new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!, +m[6]!));
        } else {
          rule.until = localDate(+m[1]!, +m[2]!, +m[3]!);
        }
        break;
      }
      case "BYDAY":
        rule.byDay = value.split(",").map((token) => {
          const m = /^([+-]?\d{1,2})?(MO|TU|WE|TH|FR|SA|SU)$/.exec(token.trim());
          if (!m) throw new RecurrenceParseError(`Invalid BYDAY: ${token}`);
          const byDay: ByDay = { weekday: CODE_TO_WEEKDAY[m[2] as WeekdayCode] };
          if (m[1] !== undefined) byDay.ordinal = Number(m[1]);
          return byDay;
        });
        break;
      case "BYMONTHDAY":
        rule.byMonthDay = value.split(",").map((v) => {
          const n = Number(v);
          if (!Number.isInteger(n) || n === 0 || n < -31 || n > 31) throw new RecurrenceParseError(`Invalid BYMONTHDAY: ${v}`);
          return n;
        });
        break;
      case "WKST": {
        const wd = CODE_TO_WEEKDAY[value as WeekdayCode];
        if (!wd) throw new RecurrenceParseError(`Invalid WKST: ${value}`);
        rule.weekStart = wd;
        break;
      }
      default:
        throw new RecurrenceParseError(`Unsupported RRULE part: ${key}`);
    }
  }
  if (!rule.freq) throw new RecurrenceParseError("FREQ is required");
  return rule as RecurrenceRule;
}

/** Candidate dates of one period (day / week / month), sorted. */
function periodDates(rule: RecurrenceRule, periodStart: LocalDate, dtstart: LocalDate): LocalDate[] {
  switch (rule.freq) {
    case "DAILY": {
      if (rule.byDay?.length && !rule.byDay.some((b) => b.weekday === weekdayOf(periodStart))) return [];
      return [periodStart];
    }
    case "WEEKLY": {
      const wkst = rule.weekStart ?? 1;
      const days = rule.byDay?.length ? rule.byDay.map((b) => b.weekday) : [weekdayOf(dtstart)];
      const unique = [...new Set(days)];
      return unique
        .map((wd) => addDaysLocal(periodStart, (wd - wkst + 7) % 7))
        .sort();
    }
    case "MONTHLY": {
      const { year, month } = localDateParts(periodStart);
      const len = daysInMonth(year, month);
      const out = new Set<string>();
      if (rule.byDay?.length) {
        for (const b of rule.byDay) {
          const matches: number[] = [];
          for (let d = 1; d <= len; d++) if (weekdayOf(localDate(year, month, d)) === b.weekday) matches.push(d);
          if (b.ordinal === undefined) matches.forEach((d) => out.add(localDate(year, month, d)));
          else {
            const idx = b.ordinal > 0 ? b.ordinal - 1 : matches.length + b.ordinal;
            const d = matches[idx];
            if (d !== undefined) out.add(localDate(year, month, d));
          }
        }
        if (rule.byMonthDay?.length) {
          // BYDAY + BYMONTHDAY intersect (RFC 5545)
          const allowed = new Set(
            rule.byMonthDay.map((md) => (md > 0 ? md : len + md + 1)).filter((d) => d >= 1 && d <= len),
          );
          for (const date of [...out]) if (!allowed.has(localDateParts(date).day)) out.delete(date);
        }
      } else {
        const days = rule.byMonthDay?.length ? rule.byMonthDay : [localDateParts(dtstart).day];
        for (const md of days) {
          const d = md > 0 ? md : len + md + 1;
          if (d >= 1 && d <= len) out.add(localDate(year, month, d)); // non-existent days are skipped
        }
      }
      return [...out].sort() as LocalDate[];
    }
  }
}

function advancePeriod(rule: RecurrenceRule, periodStart: LocalDate, interval: number): LocalDate {
  switch (rule.freq) {
    case "DAILY":
      return addDaysLocal(periodStart, interval);
    case "WEEKLY":
      return addDaysLocal(periodStart, 7 * interval);
    case "MONTHLY": {
      const { year, month } = localDateParts(periodStart);
      const idx = year * 12 + (month - 1) + interval;
      return localDate(Math.floor(idx / 12), (idx % 12) + 1, 1);
    }
  }
}

function firstPeriod(rule: RecurrenceRule, dtstart: LocalDate): LocalDate {
  switch (rule.freq) {
    case "DAILY":
      return dtstart;
    case "WEEKLY":
      return startOfWeekLocal(dtstart, rule.weekStart ?? 1);
    case "MONTHLY": {
      const { year, month } = localDateParts(dtstart);
      return localDate(year, month, 1);
    }
  }
}

/** Hard cap on generated candidates, protecting against unbounded rules. */
const MAX_ITERATIONS = 100_000;

/**
 * Expands `series` into concrete occurrences overlapping `[rangeStart, rangeEnd)`.
 * The DTSTART occurrence is always the first occurrence (RFC 5545), even if it does not match
 * BYDAY.
 */
export function expandRecurrence(
  series: RecurrenceSeries,
  rangeStart: Date,
  rangeEnd: Date,
  timeZone: string,
): Occurrence[] {
  const rule = typeof series.rule === "string" ? parseRRule(series.rule) : series.rule;
  if (!isLocalDate(series.startDate)) throw new RangeError(`Invalid startDate: ${series.startDate}`);
  const dtstart = series.startDate as LocalDate;
  const interval = Math.max(1, Math.trunc(rule.interval ?? 1));
  const exdates = new Set(series.exdates ?? []);
  const out: Occurrence[] = [];
  const rangeStartMs = rangeStart.getTime();
  const rangeEndMs = rangeEnd.getTime();
  const durationMs = Math.max(0, series.durationMinutes) * 60_000;

  const untilDate = typeof rule.until === "string" ? rule.until : null;
  const untilInstant = rule.until instanceof Date ? rule.until.getTime() : null;

  let index = 0;
  let iterations = 0;
  let period = firstPeriod(rule, dtstart);

  const emit = (date: LocalDate): "continue" | "stop" => {
    const start = localDateTimeToInstant(date, series.startTime, timeZone);
    if (untilDate !== null && date > untilDate) return "stop";
    if (untilInstant !== null && start.getTime() > untilInstant) return "stop";
    if (rule.count !== undefined && index >= rule.count) return "stop";
    const currentIndex = index++;
    if (start.getTime() >= rangeEndMs) return "stop";
    const end = addMinutes(start, series.durationMinutes);
    if (start.getTime() + durationMs > rangeStartMs || (durationMs === 0 && start.getTime() >= rangeStartMs)) {
      if (!exdates.has(date)) out.push({ date, start, end, index: currentIndex });
    }
    return "continue";
  };

  // DTSTART is always an occurrence.
  if (emit(dtstart) === "stop") return out;

  while (iterations++ < MAX_ITERATIONS) {
    for (const date of periodDates(rule, period, dtstart)) {
      if (diffDaysLocal(date, dtstart) <= 0) continue; // before or equal to DTSTART (already emitted)
      if (emit(date) === "stop") return out;
    }
    period = advancePeriod(rule, period, interval);
    // Fast-exit for rules without COUNT once we're past the range end.
    if (rule.count === undefined) {
      const periodStartInstant = localDateTimeToInstant(period, "00:00", timeZone).getTime();
      if (periodStartInstant - 86_400_000 > rangeEndMs) return out;
    }
  }
  return out;
}
