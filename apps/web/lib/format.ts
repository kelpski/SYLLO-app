"use client";

import { formatDate, formatDuration, formatRelativeDay, formatTime, type DateStyle } from "@syllo/i18n";
import { useMemo } from "react";
import { useRegion } from "@/components/app-session";
import { useLocale } from "./i18n/client";
import { daysBetweenDates } from "./tasks/filters";
import type { IsoDate } from "./time";

/** Formatting bound to the student's locale, timezone and clock preference. */
export function useFormat() {
  const locale = useLocale();
  const { timeZone, timeFormat } = useRegion();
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
      /** Relative within a week, otherwise "21. dec.". */
      dueLabel: (d: IsoDate, today: IsoDate) => {
        const diff = daysBetweenDates(today, d);
        return Math.abs(diff) <= 6
          ? formatRelativeDay(dateOnlyInstant(d), locale, { timeZone: "UTC", now: dateOnlyInstant(today), capitalize: true })
          : formatDate(dateOnlyInstant(d), locale, { timeZone: "UTC", style: "short" });
      },
      duration: (minutes: number) => formatDuration(minutes, locale),
    };
  }, [locale, timeZone, timeFormat]);
}
