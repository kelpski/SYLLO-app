/**
 * Locale-aware formatting helpers. Every helper takes an explicit locale (and timezone where
 * relevant) — nothing reads the device/server default, so output is identical on web, native
 * and the server.
 */
import { intlLocale, type Locale } from "./messages";
import { t } from "./translate";

export const DEFAULT_TIME_ZONE = "Europe/Riga";

type DateInput = Date | string | number;
const toDate = (value: DateInput) => (value instanceof Date ? value : new Date(value));

const dtfCache = new Map<string, Intl.DateTimeFormat>();
function dtf(locale: Locale, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${locale}|${JSON.stringify(options)}`;
  let f = dtfCache.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(intlLocale[locale], options);
    dtfCache.set(key, f);
  }
  return f;
}

export interface DurationOptions {
  /** "short" → "1 h 15 min" / "1 st. 15 min"; "long" → "1 hour 15 minutes" / "1 stunda 15 minūtes". */
  style?: "short" | "long";
}

/** Format a number of minutes as hours + minutes. Negative values are treated as 0. */
export function formatDuration(minutes: number, locale: Locale, options: DurationOptions = {}): string {
  const total = Math.max(0, Math.round(minutes));
  const hours = Math.floor(total / 60);
  const mins = total % 60;
  const long = options.style === "long";
  if (hours === 0) return t(locale, long ? "common.duration.minutesLong" : "common.duration.minutesShort", { minutes: mins });
  if (mins === 0) return t(locale, long ? "common.duration.hoursLong" : "common.duration.hoursShort", { hours });
  return t(locale, long ? "common.duration.hoursMinutesLong" : "common.duration.hoursMinutesShort", { hours, minutes: mins });
}

export interface TimeOptions {
  timeZone: string;
  /** Default false (24-hour clock). */
  hour12?: boolean;
}

/** "14:05" (24h default) or "2:05 pm" with `hour12`. */
export function formatTime(value: DateInput, locale: Locale, options: TimeOptions): string {
  const opts: Intl.DateTimeFormatOptions = options.hour12
    ? { hour: "numeric", minute: "2-digit", hour12: true, timeZone: options.timeZone }
    : { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: options.timeZone };
  return dtf(locale, opts).format(toDate(value));
}

export type DateStyle =
  /** "21. decembris" / "21 December" */
  | "dayMonth"
  /** "pirmdiena, 21. decembris" / "Monday 21 December" */
  | "weekdayDayMonth"
  /** "2026. gada 21. decembris" / "21 December 2026" */
  | "long"
  /** "21.12.2026" / "21/12/2026" */
  | "numeric"
  /** "21. dec." / "21 Dec" */
  | "short"
  /** "pirmdiena" / "Monday" */
  | "weekday"
  /** "Pirmd." / "Mon" */
  | "weekdayShort"
  /** "decembris" / "December" */
  | "month"
  /** "decembris 2026" style month + year */
  | "monthYear";

const DATE_STYLES: Record<DateStyle, Intl.DateTimeFormatOptions> = {
  dayMonth: { day: "numeric", month: "long" },
  weekdayDayMonth: { weekday: "long", day: "numeric", month: "long" },
  long: { day: "numeric", month: "long", year: "numeric" },
  numeric: { day: "2-digit", month: "2-digit", year: "numeric" },
  short: { day: "numeric", month: "short" },
  weekday: { weekday: "long" },
  weekdayShort: { weekday: "short" },
  month: { month: "long" },
  monthYear: { month: "long", year: "numeric" },
};

export interface DateOptions {
  timeZone: string;
  style?: DateStyle;
}

/** European date formats; Latvian month names ("21. decembris"). Default style: dayMonth. */
export function formatDate(value: DateInput, locale: Locale, options: DateOptions): string {
  const style = options.style ?? "dayMonth";
  return dtf(locale, { ...DATE_STYLES[style], timeZone: options.timeZone }).format(toDate(value));
}

/** Calendar date (Y-M-D) of an instant in a timezone. */
export function calendarDateInZone(value: DateInput, timeZone: string): { year: number; month: number; day: number } {
  const parts = dtf("en", { year: "numeric", month: "2-digit", day: "2-digit", timeZone }).formatToParts(toDate(value));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return { year: get("year"), month: get("month"), day: get("day") };
}

/** Whole calendar days from `now` to `value` in the given timezone (DST-safe). */
export function calendarDayDifference(value: DateInput, now: DateInput, timeZone: string): number {
  const a = calendarDateInZone(value, timeZone);
  const b = calendarDateInZone(now, timeZone);
  return Math.round((Date.UTC(a.year, a.month - 1, a.day) - Date.UTC(b.year, b.month - 1, b.day)) / 86_400_000);
}

export interface RelativeDayOptions {
  timeZone: string;
  /** Reference instant; defaults to the current time. */
  now?: DateInput;
  /** Capitalise the first letter ("Tomorrow" vs "tomorrow"). Default false. */
  capitalize?: boolean;
}

/** "today" / "tomorrow" / "yesterday" / "in 3 days" / "3 days ago" (lv: šodien / rīt / vakar / pēc 3 dienām / pirms 3 dienām). */
export function formatRelativeDay(value: DateInput, locale: Locale, options: RelativeDayOptions): string {
  const diff = calendarDayDifference(value, options.now ?? Date.now(), options.timeZone);
  let text: string;
  if (diff === 0) text = t(locale, "common.relativeDay.today");
  else if (diff === 1) text = t(locale, "common.relativeDay.tomorrow");
  else if (diff === -1) text = t(locale, "common.relativeDay.yesterday");
  else if (diff > 1) text = t(locale, "common.relativeDay.inDays", { days: diff });
  else text = t(locale, "common.relativeDay.daysAgo", { days: -diff });
  return options.capitalize ? text.charAt(0).toLocaleUpperCase(intlLocale[locale]) + text.slice(1) : text;
}

export type GreetingPeriod = "morning" | "afternoon" | "evening" | "night";

/** 05–11 morning · 12–17 afternoon · 18–22 evening · 23–04 night. */
export function greetingPeriodFor(hour: number): GreetingPeriod {
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  if (h >= 5 && h < 12) return "morning";
  if (h >= 12 && h < 18) return "afternoon";
  if (h >= 18 && h < 23) return "evening";
  return "night";
}

/** Catalogue key for the dashboard greeting; pass `{ name }` when the key is not `noName`. */
export function greetingKeyFor(hour: number, options: { withName?: boolean } = {}) {
  const period = greetingPeriodFor(hour);
  return options.withName === false ? (`dashboard.greeting.noName.${period}` as const) : (`dashboard.greeting.${period}` as const);
}

/** Hour (0–23) of an instant in a timezone — feed into `greetingKeyFor`. */
export function hourInZone(value: DateInput, timeZone: string): number {
  const parts = dtf("en", { hour: "2-digit", hourCycle: "h23", timeZone }).formatToParts(toDate(value));
  return Number(parts.find((p) => p.type === "hour")?.value ?? 0);
}

export interface PercentOptions {
  maximumFractionDigits?: number;
}

/** `value` is a ratio (0.75 → "75%"). */
export function formatPercent(value: number, locale: Locale, options: PercentOptions = {}): string {
  return new Intl.NumberFormat(intlLocale[locale], {
    style: "percent",
    maximumFractionDigits: options.maximumFractionDigits ?? 0,
  }).format(value);
}

export function formatNumber(value: number, locale: Locale, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(intlLocale[locale], options).format(value);
}

/** Money is always passed in (prices are configuration, never hardcoded). */
export function formatCurrency(amount: number, locale: Locale, currency = "EUR"): string {
  return new Intl.NumberFormat(intlLocale[locale], { style: "currency", currency }).format(amount);
}

/** Mirrors `GRADING_SYSTEMS` in @syllo/types. */
export type GradingSystemKey = "lv_10" | "percentage" | "letter_af" | "pass_fail" | "custom";

export interface GradeOptions {
  /** Decimal places for averages (default: 1 for lv_10, 0 for percentage). */
  fractionDigits?: number;
}

/**
 * Format a grade for display.
 *  lv_10: 7.5 → "7,5" (lv) / "7.5" (en) · percentage: 85 → "85%" · letter_af: "b" → "B" ·
 *  pass_fail: true → "Ieskaitīts"/"Passed" · custom: as-is.
 */
export function formatGrade(
  value: number | string | boolean,
  system: GradingSystemKey,
  locale: Locale,
  options: GradeOptions = {},
): string {
  switch (system) {
    case "lv_10": {
      const n = Number(value);
      if (!Number.isFinite(n)) return String(value);
      const digits = options.fractionDigits ?? (Number.isInteger(n) ? 0 : 1);
      return formatNumber(n, locale, { minimumFractionDigits: digits, maximumFractionDigits: digits });
    }
    case "percentage": {
      const n = Number(value);
      if (!Number.isFinite(n)) return String(value);
      return formatPercent(n / 100, locale, { maximumFractionDigits: options.fractionDigits ?? 0 });
    }
    case "letter_af":
      return String(value).trim().toUpperCase();
    case "pass_fail": {
      const passed = value === true || value === "pass" || value === "passed" || value === 1 || value === "1";
      return t(locale, passed ? "common.grade.passed" : "common.grade.notPassed");
    }
    default:
      return String(value);
  }
}

/** Localised weekday name for ISO weekday 1 (Mon) … 7 (Sun). */
const WEEKDAY_KEYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;
export function weekdayName(isoWeekday: number, locale: Locale, style: "long" | "short" = "long"): string {
  const key = WEEKDAY_KEYS[(((isoWeekday - 1) % 7) + 7) % 7];
  return t(locale, `common.${style === "long" ? "weekdays" : "weekdaysShort"}.${key}`);
}
