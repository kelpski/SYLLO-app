/**
 * Small, dependency-free helpers for date-only values ("YYYY-MM-DD").
 * Date-only deadlines are never converted to instants here; "today" is derived
 * from an instant + the student's IANA timezone.
 */

export type IsoDate = string;

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isIsoDate(value: string): value is IsoDate {
  const m = ISO_DATE.exec(value);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

export function assertIsoDate(value: string, label = "date"): IsoDate {
  if (!isIsoDate(value)) throw new RangeError(`${label} must be a YYYY-MM-DD date, got "${value}"`);
  return value;
}

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let f = formatterCache.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
    formatterCache.set(timeZone, f);
  }
  return f;
}

/** The calendar date of `instant` as seen in `timeZone` (IANA), e.g. Europe/Riga. */
export function localIsoDate(instant: Date, timeZone: string): IsoDate {
  const parts = formatterFor(timeZone).formatToParts(instant);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function toUtcDate(date: IsoDate): Date {
  const m = ISO_DATE.exec(assertIsoDate(date));
  return new Date(Date.UTC(Number(m![1]), Number(m![2]) - 1, Number(m![3])));
}

function fromUtcDate(d: Date): IsoDate {
  return d.toISOString().slice(0, 10);
}

/** Adds whole calendar days (DST-independent). */
export function addDays(date: IsoDate, days: number): IsoDate {
  const d = toUtcDate(date);
  d.setUTCDate(d.getUTCDate() + days);
  return fromUtcDate(d);
}

/** ISO weekday: 1 = Monday … 7 = Sunday. */
export function isoWeekday(date: IsoDate): number {
  const day = toUtcDate(date).getUTCDay();
  return day === 0 ? 7 : day;
}

/** First and last date of the week containing `date`; `weekStart` is an ISO weekday (default Monday). */
export function weekBounds(date: IsoDate, weekStart = 1): { start: IsoDate; end: IsoDate } {
  if (!Number.isInteger(weekStart) || weekStart < 1 || weekStart > 7) {
    throw new RangeError("weekStart must be an ISO weekday 1–7");
  }
  const offset = (isoWeekday(date) - weekStart + 7) % 7;
  const start = addDays(date, -offset);
  return { start, end: addDays(start, 6) };
}

/** Number of days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: IsoDate, to: IsoDate): number {
  return Math.round((toUtcDate(to).getTime() - toUtcDate(from).getTime()) / 86_400_000);
}
