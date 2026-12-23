import { useMemo } from "react";

import {
  useAvailability,
  useEvents,
  useLessons,
  useNow,
  usePreferences,
  useRecurring,
  useSessions,
  useSubjects,
  useSubtasks,
  useTasks,
  useTimeZone,
  useToday,
} from "../data/hooks";
import { buildCalendarItems, preferencesToEngine, type CalendarItem } from "./mappers";
import { buildTodayModel, type TodayModel } from "./today";

/** Calendar items for a window (lessons, commitments, events, sessions, deadlines). */
export function useCalendarItems(fromDate: string, days: number) {
  const tz = useTimeZone();
  const now = useNow(60_000);
  const lessons = useLessons();
  const recurring = useRecurring();
  const events = useEvents(fromDate, days);
  const sessions = useSessions(fromDate, days);
  const { tasks } = useTasks();
  const subjects = useSubjects();
  const items = useMemo<CalendarItem[]>(
    () =>
      buildCalendarItems({
        fromDate,
        days,
        timeZone: tz,
        now,
        lessons: lessons.data ?? [],
        recurring: recurring.data ?? [],
        events: events.events,
        overrides: events.overrides,
        sessions: sessions.sessions,
        tasks,
        subjectNames: new Map((subjects.data ?? []).map((s) => [s.id, s.name])),
        taskTitles: new Map(tasks.map((t) => [t.id, t.title])),
      }),
    [fromDate, days, tz, now, lessons.data, recurring.data, events.events, events.overrides, sessions.sessions, tasks, subjects.data],
  );
  const loading = lessons.loading || recurring.loading || events.loading || sessions.loading;
  const error = lessons.error ?? recurring.error ?? events.error ?? sessions.error;
  const refresh = async () => {
    await Promise.all([lessons.refresh(), recurring.refresh(), events.refresh(), sessions.refresh()]);
  };
  return { items, sessions: sessions.sessions, loading, error, refresh };
}

export function useTodayModel(): {
  model: TodayModel | null;
  items: CalendarItem[];
  loading: boolean;
  error: unknown;
  refresh: () => Promise<void>;
  fromCache: boolean;
} {
  const tz = useTimeZone();
  const today = useToday();
  const now = useNow(30_000);
  const tasks = useTasks();
  const subtasks = useSubtasks();
  const prefs = usePreferences();
  const availability = useAvailability();
  const cal = useCalendarItems(today, 1);
  const model = useMemo(() => {
    if (tasks.data === undefined && tasks.tasks.length === 0) return null;
    return buildTodayModel({
      now,
      timeZone: tz,
      tasks: tasks.tasks,
      subtasksByTask: subtasks.byTask,
      sessions: cal.sessions,
      items: cal.items,
      preferences: preferencesToEngine(prefs.data, availability.data ?? [], tz),
    });
  }, [now, tz, tasks.data, tasks.tasks, subtasks.byTask, cal.sessions, cal.items, prefs.data, availability.data]);
  return {
    model,
    items: cal.items,
    loading: tasks.loading || cal.loading,
    error: tasks.error ?? cal.error,
    fromCache: tasks.fromCache,
    refresh: async () => {
      await Promise.all([tasks.refresh(), subtasks.refresh(), cal.refresh(), prefs.refresh()]);
    },
  };
}
