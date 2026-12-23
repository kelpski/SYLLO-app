/** Onboarding helpers shared by the steps (pure parts are unit-tested). */
import { SUBJECT_BASE_COLORS, findSubjectPreset, subjectColorFor, subjectIconFor } from "@syllo/design-tokens";
import type { EventType } from "@syllo/types";

export const ONBOARDING_STEPS = ["welcome", "personal", "academic", "school", "calendar", "study", "notifications", "plan"] as const;
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

/** Same suggestions as the web onboarding (Latvian secondary-school subjects). */
export const LV_DEFAULT_SUBJECTS = [
  "Matemātika",
  "Latviešu valoda",
  "Literatūra",
  "Angļu valoda",
  "Bioloģija",
  "Fizika",
  "Ķīmija",
  "Vēsture",
  "Ekonomika",
  "Datorika",
  "Ģeogrāfija",
  "Sports un veselība",
  "Krievu valoda",
  "Vācu valoda",
] as const;

/** Stored appearance for a new subject (hex colour + lucide icon), like the web picker. */
export function defaultSubjectAppearance(name: string): { color: string; icon: string } {
  const preset = findSubjectPreset(name);
  const key = preset?.color ?? subjectColorFor(name);
  return { color: SUBJECT_BASE_COLORS[key], icon: preset?.icon ?? subjectIconFor(name) };
}

export const COMMITMENT_TYPES = { sports: "sports_training", music: "personal_appointment", work: "work", tutoring: "personal_appointment", travel: "travel", other: "custom" } as const satisfies Record<string, EventType>;
export type CommitmentKind = keyof typeof COMMITMENT_TYPES;

const CODES = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"] as const;
/** ISO weekdays → weekly RRULE (same format as the web commitments editor). */
export function buildWeeklyRRule(days: readonly number[], interval = 1): string {
  const codes = [...new Set(days)].filter((d) => d >= 1 && d <= 7).sort().map((d) => CODES[d - 1]).join(",");
  return `FREQ=WEEKLY${interval > 1 ? `;INTERVAL=${interval}` : ""};BYDAY=${codes}`;
}

export function hmToMinutes(hm: string): number {
  const [h, m] = hm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

/** Resume at the saved step (profiles.onboarding_step), clamped. */
export function resumeStep(saved: number | null | undefined): number {
  return Math.min(Math.max(saved ?? 0, 0), ONBOARDING_STEPS.length - 1);
}
