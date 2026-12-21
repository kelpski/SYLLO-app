/**
 * Calendar-date and wall-clock-time primitives.
 *
 * A `LocalDate` is a date on the user's calendar ("2026-12-21") with no time zone attached.
 * Date-only deadlines are stored and compared as `LocalDate`s so they never shift when the
 * user's timezone or DST changes. All arithmetic here is pure integer arithmetic on the
 * proleptic Gregorian calendar (no `Date` objects, no system timezone).
 */

declare const localDateBrand: unique symbol;

/** ISO calendar date `YYYY-MM-DD` in the user's timezone. */
export type LocalDate = string & { readonly [localDateBrand]: true };

/** Wall-clock time `HH:mm` (24h). `24:00` is accepted as "end of day" where documented. */
export type LocalTime = string;

/** ISO weekday: 1 = Monday … 7 = Sunday. */
export type IsoWeekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;

const LOCAL_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const LOCAL_TIME_RE = /^(\d{1,2}):(\d{2})$/;

export interface DateParts {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

export function isValidDateParts(year: number, month: number, day: number): boolean {
  return (
    Number.isInteger(year) &&
    Number.isInteger(month) &&
    Number.isInteger(day) &&
    year >= 1 &&
    year <= 9999 &&
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <= daysInMonth(year, month)
  );
}

export function isLocalDate(value: unknown): value is LocalDate {
  if (typeof value !== "string") return false;
  const m = LOCAL_DATE_RE.exec(value);
  if (!m) return false;
  return isValidDateParts(Number(m[1]), Number(m[2]), Number(m[3]));
}

/** Validates and brands a string as a `LocalDate`. Throws `RangeError` when invalid. */
export function asLocalDate(value: string): LocalDate {
  if (!isLocalDate(value)) throw new RangeError(`Invalid LocalDate: ${value}`);
  return value;
}

const pad2 = (n: number): string => (n < 10 ? `0${n}` : String(n));
const pad4 = (n: number): string => String(n).padStart(4, "0");

/** Builds a `LocalDate` from parts (month is 1-based). Throws `RangeError` when invalid. */
export function localDate(year: number, month: number, day: number): LocalDate {
  if (!isValidDateParts(year, month, day)) {
    throw new RangeError(`Invalid date parts: ${year}-${month}-${day}`);
  }
  return `${pad4(year)}-${pad2(month)}-${pad2(day)}` as LocalDate;
}

export function localDateParts(date: LocalDate | string): DateParts {
  const m = LOCAL_DATE_RE.exec(date);
  if (!m) throw new RangeError(`Invalid LocalDate: ${date}`);
  return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
}

/**
 * Days since 1970-01-01 for a civil date (Howard Hinnant's `days_from_civil`).
 * Exact for the whole proleptic Gregorian calendar.
 */
export function daysFromCivil(year: number, month: number, day: number): number {
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const mp = month > 2 ? month - 3 : month + 9;
  const doy = Math.floor((153 * mp + 2) / 5) + day - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

/** Inverse of {@link daysFromCivil}. */
export function civilFromDays(days: number): DateParts {
  const z = days + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const day = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const month = mp < 10 ? mp + 3 : mp - 9;
  const year = yoe + era * 400 + (month <= 2 ? 1 : 0);
  return { year, month, day };
}

/** Epoch-day number of a `LocalDate` (days since 1970-01-01). */
export function localDateToEpochDay(date: LocalDate | string): number {
  const { year, month, day } = localDateParts(date);
  return daysFromCivil(year, month, day);
}

export function epochDayToLocalDate(epochDay: number): LocalDate {
  const { year, month, day } = civilFromDays(epochDay);
  return localDate(year, month, day);
}

/** Adds (or subtracts) whole calendar days. Independent of DST by construction. */
export function addDaysLocal(date: LocalDate | string, days: number): LocalDate {
  return epochDayToLocalDate(localDateToEpochDay(date) + Math.trunc(days));
}

/** Calendar days from `earlier` to `later` (`later − earlier`; negative when reversed). */
export function diffDaysLocal(later: LocalDate | string, earlier: LocalDate | string): number {
  return localDateToEpochDay(later) - localDateToEpochDay(earlier);
}

/** Adds calendar months, clamping the day to the target month's length (31.01 + 1 → 28/29.02). */
export function addMonthsLocal(date: LocalDate | string, months: number): LocalDate {
  const { year, month, day } = localDateParts(date);
  const index = year * 12 + (month - 1) + Math.trunc(months);
  const y = Math.floor(index / 12);
  const m = index - y * 12 + 1;
  return localDate(y, m, Math.min(day, daysInMonth(y, m)));
}

/** ISO weekday (1 = Monday … 7 = Sunday). */
export function weekdayOf(date: LocalDate | string): IsoWeekday {
  const epochDay = localDateToEpochDay(date);
  // 1970-01-01 was a Thursday (ISO 4).
  const wd = ((((epochDay + 3) % 7) + 7) % 7) + 1;
  return wd as IsoWeekday;
}

/** First day of the week containing `date`, where weeks start on `weekStart` (default Monday). */
export function startOfWeekLocal(date: LocalDate | string, weekStart: IsoWeekday | number = 1): LocalDate {
  const wd = weekdayOf(date);
  const back = (wd - weekStart + 7) % 7;
  return addDaysLocal(date, -back);
}

export function compareLocalDate(a: LocalDate | string, b: LocalDate | string): number {
  return a < b ? -1 : a > b ? 1 : 0; // ISO format sorts lexicographically
}

export function minLocalDate<T extends string>(a: T, b: T): T {
  return a <= b ? a : b;
}

export function maxLocalDate<T extends string>(a: T, b: T): T {
  return a >= b ? a : b;
}

/** Inclusive list of dates from `start` to `end`. Empty when `end < start`. */
export function eachDayLocal(start: LocalDate | string, end: LocalDate | string): LocalDate[] {
  const out: LocalDate[] = [];
  const s = localDateToEpochDay(start);
  const e = localDateToEpochDay(end);
  for (let d = s; d <= e; d++) out.push(epochDayToLocalDate(d));
  return out;
}

export function isWeekend(date: LocalDate | string): boolean {
  return weekdayOf(date) >= 6;
}

// ---------------------------------------------------------------------------------------------
// LocalTime
// ---------------------------------------------------------------------------------------------

/** `true` for `HH:mm` between `00:00` and `24:00` inclusive. */
export function isLocalTime(value: unknown): value is LocalTime {
  if (typeof value !== "string") return false;
  const m = LOCAL_TIME_RE.exec(value);
  if (!m) return false;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h === 24) return min === 0;
  return h >= 0 && h <= 23 && min >= 0 && min <= 59;
}

/** Minutes since midnight for `HH:mm` (`24:00` → 1440). Throws `RangeError` when invalid. */
export function localTimeToMinutes(time: LocalTime): number {
  if (!isLocalTime(time)) throw new RangeError(`Invalid LocalTime: ${time}`);
  const [h, m] = time.split(":");
  return Number(h) * 60 + Number(m);
}

/** Formats minutes since midnight as `HH:mm`. Values are wrapped into 0..1439 except 1440 → `24:00`. */
export function minutesToLocalTime(minutes: number): LocalTime {
  const total = Math.round(minutes);
  if (total === 1440) return "24:00";
  const wrapped = ((total % 1440) + 1440) % 1440;
  return `${pad2(Math.floor(wrapped / 60))}:${pad2(wrapped % 60)}`;
}
