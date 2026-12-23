/** iOS widget instances (only when the build includes the widget extension). */
import { env } from "../lib/env";
import type { SnapshotTarget } from "../modules/syllo-widgets";

export const WIDGET_NAMES = ["SylloToday", "SylloNextLesson", "SylloDeadlines", "SylloProgress", "SylloRecommendation", "SylloWorkload", "SylloFocus"] as const;

type Target = SnapshotTarget & { getTimeline?: () => Promise<{ props: unknown }[]> };

export function widgetTargets(): Record<string, Target> {
  if (!env.widgetsEnabled) return {};
  try {
    /* eslint-disable @typescript-eslint/no-require-imports */
    return {
      SylloToday: require("./ios/SylloToday").todayWidget,
      SylloNextLesson: require("./ios/SylloNextLesson").nextLessonWidget,
      SylloDeadlines: require("./ios/SylloDeadlines").deadlinesWidget,
      SylloProgress: require("./ios/SylloProgress").progressWidget,
      SylloRecommendation: require("./ios/SylloRecommendation").recommendationWidget,
      SylloWorkload: require("./ios/SylloWorkload").workloadWidget,
      SylloFocus: require("./ios/SylloFocus").focusWidget,
    };
    /* eslint-enable @typescript-eslint/no-require-imports */
  } catch {
    return {};
  }
}
