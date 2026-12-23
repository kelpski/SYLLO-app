/** Device helpers around `@syllo/utils` (all date maths lives in the shared package). */
import { minutesBetween } from "@syllo/utils";

export function deviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Riga";
  } catch {
    return "Europe/Riga";
  }
}

/** "HH:mm" of an instant in a timezone. */
export function hhmm(d: Date, timeZone: string, locale = "lv-LV"): string {
  return new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", hour12: false, timeZone }).format(d);
}

export function minutesUntil(target: Date, now: Date): number {
  return Math.max(0, Math.ceil(minutesBetween(now, target)));
}
