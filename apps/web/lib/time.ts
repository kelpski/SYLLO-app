/**
 * Timezone helpers for the web UI — thin adapters over @syllo/utils (localDate/timezone), kept
 * so existing callers keep their tolerant signatures (e.g. "HH:MM:SS" times from Postgres).
 */
import { addDays, isoWeekday, localIsoDate, type IsoDate } from "@syllo/database";
import {
  addMonthsLocal,
  eachDayLocal,
  instantToLocal,
  localDateTimeToInstant,
  localTimeToMinutes,
} from "@syllo/utils";

export { addDays, isoWeekday, localIsoDate, type IsoDate };

/** "HH:MM[:SS]" → "HH:MM" (Postgres `time` columns carry seconds). */
const hhmm = (time: string) => {
  const [h = "0", m = "0"] = time.split(":");
  return `${h.padStart(2, "0")}:${m.padStart(2, "0")}`;
};

/** The instant of a local wall-clock time ("HH:MM[:SS]") on `date` in `timeZone` (DST-safe). */
export function zonedTimeToInstant(date: IsoDate, time: string, timeZone: string): Date {
  const [, , ss = "0"] = time.split(":");
  const base = localDateTimeToInstant(date, hhmm(time), timeZone);
  return Number(ss) ? new Date(base.getTime() + Number(ss) * 1000) : base;
}

/** Minutes since local midnight of `instant` in `timeZone`. */
export function minutesIntoDay(instant: Date, timeZone: string): number {
  return instantToLocal(instant, timeZone).minutesOfDay;
}

/** "HH:MM" local time of an instant. */
export function localTime(instant: Date, timeZone: string): string {
  return instantToLocal(instant, timeZone).time;
}

/** Inclusive list of dates from `from` to `to`. */
export function dateRange(from: IsoDate, to: IsoDate): IsoDate[] {
  return to < from ? [] : eachDayLocal(from, to);
}

export function timeToMinutes(time: string): number {
  try {
    return localTimeToMinutes(hhmm(time));
  } catch {
    return 0;
  }
}

export function minutesToTime(minutes: number): string {
  const m = ((Math.round(minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** First day of the month containing `date`. */
export function startOfMonth(date: IsoDate): IsoDate {
  return `${date.slice(0, 8)}01`;
}

/** First day of the month `months` away from the month of `date`. */
export function addMonths(date: IsoDate, months: number): IsoDate {
  return addMonthsLocal(startOfMonth(date), months);
}
