import type { ProfileRow, UserPreferencesRow } from "@syllo/database";

/** The app session shared by every client component (serializable). */
export interface AppSession {
  userId: string;
  email: string | null;
  providers: string[];
  profile: Pick<
    ProfileRow,
    "preferred_name" | "country" | "grade_level" | "school_name" | "timezone" | "locale" | "grading_system" | "birth_year" | "onboarding_step" | "onboarding_completed_at" | "is_demo"
  >;
  preferences: UserPreferencesRow | null;
}

export const DEFAULT_TIME_ZONE = "Europe/Riga";

export function defaultProfile(): AppSession["profile"] {
  return {
    preferred_name: null,
    country: "LV",
    grade_level: null,
    school_name: null,
    timezone: DEFAULT_TIME_ZONE,
    locale: "lv",
    grading_system: "lv_10",
    birth_year: null,
    onboarding_step: 0,
    onboarding_completed_at: null,
    is_demo: false,
  };
}

/** Effective display settings with defaults when the preferences row is missing. */
export function displayPrefs(prefs: UserPreferencesRow | null) {
  return {
    timeFormat: (prefs?.time_format ?? "24h") as "24h" | "12h",
    weekStart: prefs?.week_start ?? 1,
    dateFormat: prefs?.date_format ?? "dd.MM.yyyy",
    reducedMotion: prefs?.reduced_motion ?? false,
  };
}
