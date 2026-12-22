import type { NotificationCategory } from "@syllo/types";
import type { CategoryPreference, NotificationPreferences } from "./types";

/**
 * Defaults (documented in docs/integrations/README.md#notifications). With the default due time
 * of 08:00, homework reminders land at 19:00 the evening before and 07:00 on the day; assessment
 * reminders at 19:00 three days and one day before.
 */
export const DEFAULT_CATEGORY_PREFERENCES: Record<NotificationCategory, CategoryPreference> = {
  morning_briefing: { enabled: true, time: "07:15" },
  upcoming_lesson: { enabled: false, leadMinutes: [10] },
  homework_deadline: { enabled: true, leadMinutes: [13 * 60, 60] },
  assessment_reminder: { enabled: true, leadMinutes: [3 * 1440 - 11 * 60, 13 * 60] },
  study_session_reminder: { enabled: true, leadMinutes: [10] },
  schedule_conflict: { enabled: true },
  missed_study_session: { enabled: true },
  new_imported_assignment: { enabled: true, dailyCap: 3 },
  updated_assignment: { enabled: true, dailyCap: 3 },
  preparation_recommendation: { enabled: true, time: "17:00", dailyCap: 1 },
  evening_summary: { enabled: true, time: "20:00" },
  weekly_report: { enabled: true, time: "18:00" },
};

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  enabled: true,
  categories: {},
  quietHours: { start: "22:00", end: "07:00" },
  dailyCap: 8,
  defaultDueTime: "08:00",
};

export function categoryPreference(prefs: NotificationPreferences, category: NotificationCategory): CategoryPreference {
  return { ...DEFAULT_CATEGORY_PREFERENCES[category], ...(prefs.categories[category] ?? {}) } as CategoryPreference;
}
