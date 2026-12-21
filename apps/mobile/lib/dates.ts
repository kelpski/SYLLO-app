/**
 * Minimal local-date helpers for the stage-1 shell.
 * TODO(stage2): use `@syllo/utils` (Europe/Riga-aware, DST-safe date-only deadline maths).
 */
export function toLocalISODate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function addDays(d: Date, days: number): Date {
  const n = new Date(d);
  n.setDate(n.getDate() + days);
  return n;
}

export function deviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Riga";
  } catch {
    return "Europe/Riga";
  }
}

export type DayPart = "morning" | "afternoon" | "evening";
export function dayPart(d: Date): DayPart {
  const h = d.getHours();
  return h < 12 ? "morning" : h < 18 ? "afternoon" : "evening";
}
