"use client";

import { formatDate, formatDuration, formatRelativeDay, formatTime, type DateStyle } from "@syllo/i18n";
import { useMemo } from "react";
import { useRegion } from "@/components/app-session";
import { useLocale } from "./i18n/client";
import { daysBetweenDates } from "./tasks/filters";
import type { IsoDate } from "./time";

/** Formats a local date (YYYY-MM-DD) with the student's numeric date pattern (dd.MM.yyyy, yyyy-MM-dd, MM/dd/yyyy…). */
export function formatNumericDate(date: IsoDate, pattern: string): string {
  const [y = "", m = "", d = ""] = date.split("-");
  return pattern.replace(/yyyy/g, y).replace(/yy/g, y.slice(2)).replace(/MM/g, m).replace(/dd/g, d);
}

/** Formatting bound to the student's locale, timezone, clock and date-format preferences. */
export function useFormat() {
  const locale = useLocale();
  const { timeZone, timeFormat, dateFormat } = useRegion();
  return useMemo(() => {
    const hour12 = timeFormat === "12h";
    // Date-only values are formatted at UTC noon in UTC so they never shift a day.
    const dateOnlyInstant = (d: IsoDate) => new Date(`${d}T12:00:00Z`);
    return {
      locale,
      timeZone,
      hour12,
      time: (d: Date | string) => formatTime(d, locale, { timeZone, hour12 }),
      date: (d: Date | string, style: DateStyle = "dayMonth") => formatDate(d, locale, { timeZone, style }),
      dateOnly: (d: IsoDate, style: DateStyle = "dayMonth") => formatDate(dateOnlyInstant(d), locale, { timeZone: "UTC", style }),
      relativeDay: (d: IsoDate, today: IsoDate, capitalize = false) =>
        formatRelativeDay(dateOnlyInstant(d), locale, { timeZone: "UTC", now: dateOnlyInstant(today), capitalize }),
      /** Numeric date in the student's chosen format (Settings → Region). */
      numeric: (d: IsoDate) => formatNumericDate(d, dateFormat),
      /** Relative within a week, "21. dec." this year, otherwise the numeric preference. */
      dueLabel: (d: IsoDate, today: IsoDate) => {
        const diff = daysBetweenDates(today, d);
        if (Math.abs(diff) <= 6) return formatRelativeDay(dateOnlyInstant(d), locale, { timeZone: "UTC", now: dateOnlyInstant(today), capitalize: true });
        if (d.slice(0, 4) !== today.slice(0, 4)) return formatNumericDate(d, dateFormat);
        return formatDate(dateOnlyInstant(d), locale, { timeZone: "UTC", style: "short" });
      },
      duration: (minutes: number) => formatDuration(minutes, locale),
    };
  }, [locale, timeZone, timeFormat, dateFormat]);
}
