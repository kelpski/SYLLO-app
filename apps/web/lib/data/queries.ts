"use client";

import { useQuery as useTanstackQuery, useQueryClient, type DefaultError, type QueryKey, type UseQueryOptions, type UseQueryResult } from "@tanstack/react-query";
import {
  getTask,
  listCalendarEvents,
  listRecurrenceOverrides,
  listRecurringEvents,
  listSchoolLessons,
  listStudySessions,
  listSubjects,
  listTaskHistory,
  listTasks,
  type TaskView,
  isRepositoryError,
  unwrap,
} from "@syllo/database";
import { useCallback, useSyncExternalStore } from "react";
import { useAppSession, useRegion } from "@/components/app-session";
import { buildCalendarItems, type CalendarItem } from "../calendar/items";
import { addDays, zonedTimeToInstant, type IsoDate } from "../time";
import { useSupabase } from "./supabase-browser";


const noopSubscribe = () => () => {};

/** False during server render and hydration, true afterwards. */
export function useHydrated(): boolean {
  return useSyncExternalStore(noopSubscribe, () => true, () => false);
}

/**
 * useQuery that reports "pending" until hydration has finished. Suspense boundaries can hydrate
 * after other components already filled the cache; without this the first client render would
 * differ from the server HTML (which never has query data).
 */
export function useQuery<TData, TKey extends QueryKey = QueryKey>(
  options: UseQueryOptions<TData, DefaultError, TData, TKey>,
): UseQueryResult<TData> {
  const result = useTanstackQuery(options);
  const hydrated = useHydrated();
  if (hydrated) return result;
  return { ...result, data: undefined, isPending: true, isSuccess: false, isError: false, error: null, status: "pending" } as UseQueryResult<TData>;
}

export const qk = {
  subjects: (archived = false) => ["subjects", { archived }] as const,
  tasks: (view: TaskView, extra: Record<string, unknown> = {}) => ["tasks", view, extra] as const,
  task: (id: string) => ["task", id] as const,
  taskHistory: (id: string) => ["task-history", id] as const,
  calendar: (from: string, to: string) => ["calendar", from, to] as const,
  lessons: () => ["lessons"] as const,
  terms: () => ["terms"] as const,
  notificationPrefs: () => ["notification-prefs"] as const,
  availability: () => ["availability"] as const,
  recurring: () => ["recurring"] as const,
  goals: () => ["goals"] as const,
};

/**
 * Root query keys invalidated by realtime changes, per table. Only tables in the
 * `supabase_realtime` publication (migration 0010) are listed: subscribing to an unpublished
 * table makes Realtime reject the whole channel.
 */
export const TABLE_KEYS: Record<string, string[]> = {
  tasks: ["tasks", "task", "task-history", "calendar"],
  task_subtasks: ["task", "tasks"],
  subjects: ["subjects", "calendar", "lessons"],
  calendar_events: ["calendar"],
  study_sessions: ["calendar"],
};

export function useInvalidate() {
  const qc = useQueryClient();
  return useCallback((...roots: string[]) => Promise.all(roots.map((r) => qc.invalidateQueries({ queryKey: [r] }))), [qc]);
}

export function useSubjects(includeArchived = false) {
  const db = useSupabase();
  return useQuery({ queryKey: qk.subjects(includeArchived), queryFn: () => listSubjects(db, { includeArchived }) });
}

export function useTasks(view: TaskView, options: { subjectId?: string; limit?: number; enabled?: boolean } = {}) {
  const db = useSupabase();
  const { timeZone, weekStart } = useRegion();
  return useQuery({
    queryKey: qk.tasks(view, { subjectId: options.subjectId, limit: options.limit }),
    queryFn: () => listTasks(db, { view, timeZone, weekStart, ...(options.subjectId ? { subjectId: options.subjectId } : {}), ...(options.limit ? { limit: options.limit } : {}) }),
    enabled: options.enabled ?? true,
  });
}

export function useTask(id: string | null) {
  const db = useSupabase();
  return useQuery({ queryKey: qk.task(id ?? ""), queryFn: () => getTask(db, id!), enabled: Boolean(id) });
}

export function useTaskHistory(id: string | null) {
  const db = useSupabase();
  return useQuery({ queryKey: qk.taskHistory(id ?? ""), queryFn: () => listTaskHistory(db, id!), enabled: Boolean(id) });
}

export function useLessons() {
  const db = useSupabase();
  return useQuery({ queryKey: qk.lessons(), queryFn: () => listSchoolLessons(db) });
}

export function useRecurringEvents() {
  const db = useSupabase();
  return useQuery({ queryKey: qk.recurring(), queryFn: () => listRecurringEvents(db) });
}

export function useAcademicTerms() {
  const db = useSupabase();
  return useQuery({
    queryKey: qk.terms(),
    queryFn: async () => unwrap(await db.from("academic_terms").select("*").order("starts_on", { ascending: false }), "terms.list"),
  });
}

export function useNotificationPrefs() {
  const db = useSupabase();
  return useQuery({
    queryKey: qk.notificationPrefs(),
    queryFn: async () => unwrap(await db.from("notification_preferences").select("*").order("category"), "notificationPrefs.list"),
  });
}

export function useAvailabilityRules() {
  const db = useSupabase();
  return useQuery({
    queryKey: qk.availability(),
    queryFn: async () => unwrap(await db.from("availability_rules").select("*").order("weekday").order("start_time"), "availability.list"),
  });
}

/** All calendar items between two local dates (inclusive), with every source merged. */
export function useCalendarItems(from: IsoDate, to: IsoDate) {
  const db = useSupabase();
  const { timeZone } = useRegion();
  return useQuery({
    queryKey: qk.calendar(from, to),
    queryFn: async (): Promise<CalendarItem[]> => {
      const start = zonedTimeToInstant(from, "00:00", timeZone);
      const end = zonedTimeToInstant(addDays(to, 1), "00:00", timeZone);
      const [events, recurring, overrides, lessons, sessions, deadlines, subjects] = await Promise.all([
        listCalendarEvents(db, { from: start, to: end, timeZone }),
        listRecurringEvents(db),
        listRecurrenceOverrides(db, { from: new Date(start.getTime() - 86_400_000), to: new Date(end.getTime() + 86_400_000) }),
        listSchoolLessons(db),
        listStudySessions(db, { from: start, to: end }),
        unwrap(
          await db.from("tasks").select("*").is("deleted_at", null).in("status", ["todo", "in_progress", "completed"]).gte("due_date", from).lte("due_date", to),
          "calendar.deadlines",
        ),
        listSubjects(db, { includeArchived: true }),
      ]);
      return buildCalendarItems({ events, recurring, overrides, lessons, sessions, deadlines, subjects }, { from, to, timeZone });
    },
  });
}

/** i18n key for a failed query/mutation. */
export function errorKey(error: unknown): string {
  if (isRepositoryError(error)) {
    switch (error.code) {
      case "network":
        return "errors.network.description";
      case "forbidden":
        return "errors.permission.description";
      case "unauthenticated":
        return "errors.sessionExpired.description";
      case "stale_version":
        return "sync.conflict";
      case "validation":
        return "errors.invalid.title";
      case "not_found":
        return "errors.notFound.description";
      default:
        return "errors.server.description";
    }
  }
  if (typeof navigator !== "undefined" && !navigator.onLine) return "errors.offline.description";
  return "errors.server.description";
}

export function useUserId() {
  return useAppSession().userId;
}
