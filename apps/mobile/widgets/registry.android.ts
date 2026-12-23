/** Android widget instances (Glance). */
import { env } from "../lib/env";
import type { SnapshotTarget } from "../modules/syllo-widgets";

export const WIDGET_NAMES = ["SylloToday", "SylloDeadlines", "SylloProgress", "SylloFocus"] as const;

export function widgetTargets(): Record<string, SnapshotTarget> {
  if (!env.widgetsEnabled) return {};
  try {
    /* eslint-disable @typescript-eslint/no-require-imports */
    return {
      SylloToday: require("./android/SylloToday").todayWidget,
      SylloDeadlines: require("./android/SylloDeadlines").deadlinesWidget,
      SylloProgress: require("./android/SylloProgress").progressWidget,
      SylloFocus: require("./android/SylloFocus").focusWidget,
    };
    /* eslint-enable @typescript-eslint/no-require-imports */
  } catch {
    return {};
  }
}
