/** Minimal time-zone helpers (Intl-based) so prompts receive explicit, correct local context. */

export type InstantLike = Date | string | number;

export function toDate(now: InstantLike): Date {
  const d = now instanceof Date ? now : new Date(now);
  if (Number.isNaN(d.getTime())) throw new RangeError(`Invalid instant: ${String(now)}`);
  return d;
}

/** Local calendar date 'YYYY-MM-DD' of `now` in `timezone`. */
export function localDate(now: InstantLike, timezone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(toDate(now));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** Local wall-clock time 'HH:MM' of `now` in `timezone`. */
export function localTime(now: InstantLike, timezone: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(toDate(now));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return `${get("hour")}:${get("minute")}`;
}

/** UTC offset like "+02:00" of `timezone` at `now`. */
export function utcOffset(now: InstantLike, timezone: string): string {
  const name = new Intl.DateTimeFormat("en-US", { timeZone: timezone, timeZoneName: "longOffset" })
    .formatToParts(toDate(now))
    .find((p) => p.type === "timeZoneName")?.value;
  const m = name?.match(/GMT([+-]\d{2}:\d{2})/);
  return m ? m[1]! : "+00:00";
}

const WEEKDAY_EN = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function localWeekdayName(now: InstantLike, timezone: string): string {
  const date = localDate(now, timezone);
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return WEEKDAY_EN[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]!;
}

/** "Monday 2026-12-21 14:05 (Europe/Riga, UTC+02:00)". */
export function describeNow(now: InstantLike, timezone: string): string {
  return `${localWeekdayName(now, timezone)} ${localDate(now, timezone)} ${localTime(now, timezone)} (${timezone}, UTC${utcOffset(now, timezone)})`;
}
