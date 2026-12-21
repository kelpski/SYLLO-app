/**
 * Instant ⇄ local (wall-clock) conversions for IANA time zones.
 *
 * Instants are plain `Date` objects (UTC epoch milliseconds). Local values are
 * `LocalDate` + `LocalTime`. Every function takes the timezone explicitly — the system
 * timezone is never consulted.
 *
 * Offsets come from `tzOffset` (`@date-fns/tz`, backed by `Intl.DateTimeFormat`). If the
 * runtime's Intl lacks `timeZoneName: "longOffset"` (some Hermes builds), we fall back to
 * `formatToParts`, which is universally available wherever Intl time zones are.
 */
import { TZDate, tzOffset } from "@date-fns/tz";
import {
  type IsoWeekday,
  type LocalDate,
  type LocalTime,
  addDaysLocal,
  epochDayToLocalDate,
  localDateParts,
  localTimeToMinutes,
  minutesToLocalTime,
  daysFromCivil,
  weekdayOf,
} from "./localDate";

const MS_PER_MINUTE = 60_000;
const MS_PER_DAY = 86_400_000;

const partsFormatterCache = new Map<string, Intl.DateTimeFormat>();

function offsetViaParts(timeZone: string, instant: Date): number {
  let fmt = partsFormatterCache.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    partsFormatterCache.set(timeZone, fmt);
  }
  const get = (type: string): number => {
    const part = fmt!.formatToParts(instant).find((p) => p.type === type);
    return part ? Number(part.value) : NaN;
  };
  const hour = get("hour") % 24;
  const asUtc =
    daysFromCivil(get("year"), get("month"), get("day")) * MS_PER_DAY +
    (hour * 3600 + get("minute") * 60 + get("second")) * 1000;
  const truncated = Math.floor(instant.getTime() / 1000) * 1000;
  return Math.round((asUtc - truncated) / MS_PER_MINUTE);
}

/**
 * UTC offset in minutes of `timeZone` at `instant` (Europe/Riga: 120 in winter, 180 in summer).
 * Throws `RangeError` for unknown time zones.
 */
export function getTimezoneOffsetMinutes(timeZone: string, instant: Date): number {
  let offset = NaN;
  try {
    offset = tzOffset(timeZone, instant);
  } catch {
    offset = NaN;
  }
  if (Number.isNaN(offset)) {
    try {
      offset = offsetViaParts(timeZone, instant);
    } catch {
      offset = NaN;
    }
  }
  if (Number.isNaN(offset)) throw new RangeError(`Unknown time zone: ${timeZone}`);
  return offset;
}

export function isValidTimeZone(timeZone: string): boolean {
  try {
    getTimezoneOffsetMinutes(timeZone, new Date(0));
    return true;
  } catch {
    return false;
  }
}

export interface LocalDateTime {
  date: LocalDate;
  time: LocalTime;
  /** Minutes since local midnight (0..1439). */
  minutesOfDay: number;
  weekday: IsoWeekday;
  /** UTC offset in minutes in effect at that instant. */
  offsetMinutes: number;
}

/** Converts an instant to the wall-clock date/time in `timeZone`. */
export function instantToLocal(instant: Date, timeZone: string): LocalDateTime {
  const offsetMinutes = getTimezoneOffsetMinutes(timeZone, instant);
  const localMs = instant.getTime() + offsetMinutes * MS_PER_MINUTE;
  const epochDay = Math.floor(localMs / MS_PER_DAY);
  const minutesOfDay = Math.floor((localMs - epochDay * MS_PER_DAY) / MS_PER_MINUTE);
  const date = epochDayToLocalDate(epochDay);
  return {
    date,
    time: minutesToLocalTime(minutesOfDay),
    minutesOfDay,
    weekday: weekdayOf(date),
    offsetMinutes,
  };
}

/** The user's current calendar date. `now` must be passed in — no clock access here. */
export function todayIn(timeZone: string, now: Date): LocalDate {
  return instantToLocal(now, timeZone).date;
}

/** A `TZDate` (date-fns time-zone aware Date) for interop with date-fns functions. */
export function toZonedDate(instant: Date, timeZone: string): TZDate {
  return new TZDate(instant.getTime(), timeZone);
}

export type LocalResolution = "exact" | "gap" | "overlap";

export interface ResolvedLocalDateTime {
  instant: Date;
  /**
   * - `exact`: the wall-clock time exists exactly once.
   * - `gap`: the wall-clock time does not exist (spring-forward). It is shifted forward by the
   *   length of the gap — Riga 29.03.2026 03:30 → 04:30 EEST (= 01:30Z).
   * - `overlap`: the wall-clock time exists twice (fall-back). The EARLIER instant (the first
   *   occurrence, still on summer time) is returned — Riga 25.10.2026 03:30 → 00:30Z.
   *
   * These are the RFC 5545 / Temporal "compatible" disambiguation rules.
   */
  resolution: LocalResolution;
}

/**
 * Converts a wall-clock date/time in `timeZone` to an instant, handling DST deterministically
 * (see {@link ResolvedLocalDateTime.resolution}). `24:00` means midnight at the start of the
 * next day.
 */
export function resolveLocalDateTime(
  date: LocalDate | string,
  time: LocalTime,
  timeZone: string,
): ResolvedLocalDateTime {
  const { year, month, day } = localDateParts(date);
  const wallMs = daysFromCivil(year, month, day) * MS_PER_DAY + localTimeToMinutes(time) * MS_PER_MINUTE;
  const before = getTimezoneOffsetMinutes(timeZone, new Date(wallMs - MS_PER_DAY));
  const after = getTimezoneOffsetMinutes(timeZone, new Date(wallMs + MS_PER_DAY));
  const candidates = before === after ? [before] : [before, after];
  const valid: number[] = [];
  for (const offset of candidates) {
    const instantMs = wallMs - offset * MS_PER_MINUTE;
    if (getTimezoneOffsetMinutes(timeZone, new Date(instantMs)) === offset) valid.push(instantMs);
  }
  if (valid.length === 0) {
    // Also try the offset in effect at the naive instant (covers transitions not visible ±1 day).
    const probe = getTimezoneOffsetMinutes(timeZone, new Date(wallMs - before * MS_PER_MINUTE));
    const instantMs = wallMs - probe * MS_PER_MINUTE;
    if (getTimezoneOffsetMinutes(timeZone, new Date(instantMs)) === probe) {
      return { instant: new Date(instantMs), resolution: "exact" };
    }
    // Spring-forward gap: interpret with the pre-transition offset → lands after the gap.
    return { instant: new Date(wallMs - before * MS_PER_MINUTE), resolution: "gap" };
  }
  valid.sort((a, b) => a - b);
  const unique = valid.filter((v, i) => i === 0 || v !== valid[i - 1]);
  return {
    instant: new Date(unique[0]!),
    resolution: unique.length > 1 ? "overlap" : "exact",
  };
}

/** Instant for a wall-clock date/time. See {@link resolveLocalDateTime} for DST rules. */
export function localDateTimeToInstant(date: LocalDate | string, time: LocalTime, timeZone: string): Date {
  return resolveLocalDateTime(date, time, timeZone).instant;
}

/** Instant at which the local calendar day starts (local midnight, DST-safe). */
export function startOfLocalDayInstant(date: LocalDate | string, timeZone: string): Date {
  return localDateTimeToInstant(date, "00:00", timeZone);
}

/** Instant at which the local calendar day ends (= the next day's local midnight). */
export function endOfLocalDayInstant(date: LocalDate | string, timeZone: string): Date {
  return startOfLocalDayInstant(addDaysLocal(date, 1), timeZone);
}

/**
 * The instant a task is due. A date-only deadline (`dueTime === null`) is due at
 * `defaultTime` (default `23:59`) of that calendar date **in the given timezone**, so it is
 * the same calendar day wherever the user is — it never "moves" to the previous/next day.
 */
export function deadlineInstant(
  dueDate: LocalDate | string,
  dueTime: LocalTime | null | undefined,
  timeZone: string,
  defaultTime: LocalTime = "23:59",
): Date {
  return localDateTimeToInstant(dueDate, dueTime ?? defaultTime, timeZone);
}

/** Whole and fractional minutes from `a` to `b` (`b − a`). */
export function minutesBetween(a: Date, b: Date): number {
  return (b.getTime() - a.getTime()) / MS_PER_MINUTE;
}

export function addMinutes(instant: Date, minutes: number): Date {
  return new Date(instant.getTime() + minutes * MS_PER_MINUTE);
}

/** Length in minutes of a local calendar day (1440, or 1380/1500 on DST transition days). */
export function localDayLengthMinutes(date: LocalDate | string, timeZone: string): number {
  return minutesBetween(startOfLocalDayInstant(date, timeZone), endOfLocalDayInstant(date, timeZone));
}

/** Rounds an instant up to the next multiple of `stepMinutes` (UTC-aligned; fine for all whole-hour/half-hour zones). */
export function ceilToMinutes(instant: Date, stepMinutes: number): Date {
  const step = stepMinutes * MS_PER_MINUTE;
  return new Date(Math.ceil(instant.getTime() / step) * step);
}

export function floorToMinutes(instant: Date, stepMinutes: number): Date {
  const step = stepMinutes * MS_PER_MINUTE;
  return new Date(Math.floor(instant.getTime() / step) * step);
}
