/**
 * Domain data hooks: cached Supabase snapshots + optimistic overlay of queued offline changes.
 */
import type {
  CalendarEventRow,
  StudySessionRow,
  SubjectRow,
  TaskRow,
  TaskSubtaskRow,
  UserPreferencesRow,
} from "@syllo/database";
import { addDaysLocal, localDateTimeToInstant, todayIn } from "@syllo/utils";
import { useEffect, useMemo, useState } from "react";

import { useAuth } from "../auth/AuthProvider";
import { useSyncEngine, useSyncStatus } from "../offline/OfflineProvider";
import { applyPendingMutations } from "../offline/overlay";
import type { Mutation } from "../offline/types";
import {
  fetchAllSubtasks,
  fetchAvailability,
  fetchEvents,
  fetchGradesRepo,
  fetchLessons,
  fetchNotificationPrefs,
  fetchNotifications,
  fetchPreferences,
  fetchRecurring,
  fetchSessionHistory,
  fetchSessions,
  fetchSubjectsRepo,
  fetchTasks,
  fetchTerms,
  qk,
  type TasksSnapshot,
} from "./queries";
import { useQuery } from "./useQuery";

/** The student's IANA timezone (profile), defaulting to Riga. */
export function useTimeZone(): string {
  const { profile } = useAuth();
  return profile?.timezone ?? "Europe/Riga";
}

/** Re-renders every `intervalMs` (minute precision by default) for countdowns / "now" lines. */
export function useNow(intervalMs = 30_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

/** Pending queue items, refreshed whenever the queue changes. */
export function usePendingMutations(): Mutation[] {
  const engine = useSyncEngine();
  const status = useSyncStatus();
  const [list, setList] = useState<Mutation[]>([]);
  useEffect(() => {
    let alive = true;
    void engine?.queue.list().then((l) => alive && setList(l));
    if (!engine) setList([]);
    return () => {
      alive = false;
    };
  }, [engine, status.pendingCount, status.conflictCount, status.failedCount, status.lastSyncedAt]);
  return list;
}

export function usePreferences() {
  return useQuery<UserPreferencesRow>(qk.preferences, (db) => fetchPreferences(db), { staleMs: 5 * 60_000 });
}

export function useSubjects() {
  const q = useQuery<SubjectRow[]>(qk.subjects, (db) => fetchSubjectsRepo(db), { staleMs: 5 * 60_000 });
  const byId = useMemo(() => new Map((q.data ?? []).map((s) => [s.id, s] as const)), [q.data]);
  return { ...q, byId };
}

export function useTasks() {
  const tz = useTimeZone();
  const q = useQuery<TasksSnapshot>(qk.tasks, (db) => fetchTasks(db, tz));
  const pending = usePendingMutations();
  const merged = useMemo(() => {
    const all = [...(q.data?.active ?? []), ...(q.data?.completed ?? [])];
    const byId = new Map<string, TaskRow>();
    for (const t of all) byId.set(t.id, t);
    return applyPendingMutations([...byId.values()], pending, "task").filter((t) => !t.deleted_at && t.status !== "archived");
  }, [q.data, pending]);
  const byId = useMemo(() => new Map(merged.map((t) => [t.id, t] as const)), [merged]);
  return { ...q, tasks: merged as (TaskRow & { _pending?: boolean; _conflict?: boolean })[], byId };
}

export function useSubtasks() {
  const q = useQuery<TaskSubtaskRow[]>(qk.subtasks, (db) => fetchAllSubtasks(db));
  const pending = usePendingMutations();
  const merged = useMemo(() => applyPendingMutations(q.data ?? [], pending, "subtask"), [q.data, pending]);
  const byTask = useMemo(() => {
    const m = new Map<string, TaskSubtaskRow[]>();
    for (const s of merged) m.set(s.task_id, [...(m.get(s.task_id) ?? []), s]);
    for (const list of m.values()) list.sort((a, b) => a.sort_order - b.sort_order);
    return m;
  }, [merged]);
  return { ...q, subtasks: merged, byTask };
}

export function useLessons() {
  return useQuery(qk.lessons, (db) => fetchLessons(db), { staleMs: 10 * 60_000 });
}

export function useRecurring() {
  return useQuery(qk.recurring, (db) => fetchRecurring(db), { staleMs: 10 * 60_000 });
}

export function useAvailability() {
  return useQuery(qk.availability, (db) => fetchAvailability(db), { staleMs: 10 * 60_000 });
}

export function useNotificationPrefs() {
  return useQuery(qk.notificationPrefs, (db) => fetchNotificationPrefs(db), { staleMs: 10 * 60_000 });
}

export function useTerms() {
  return useQuery(qk.terms, (db) => fetchTerms(db), { staleMs: 30 * 60_000 });
}

export function useGrades() {
  return useQuery(qk.grades, (db) => fetchGradesRepo(db, {}), { staleMs: 5 * 60_000 });
}

export function useNotificationsInbox() {
  return useQuery(qk.notifications, (db) => fetchNotifications(db));
}

/** Local-date window [fromDate, fromDate + days) in the student's timezone. */
export function useDateWindow(fromDate: string, days: number) {
  const tz = useTimeZone();
  return useMemo(() => {
    const from = localDateTimeToInstant(fromDate, "00:00", tz);
    const to = localDateTimeToInstant(addDaysLocal(fromDate, days), "00:00", tz);
    return { from, to, tz };
  }, [fromDate, days, tz]);
}

export function useEvents(fromDate: string, days: number) {
  const { from, to, tz } = useDateWindow(fromDate, days);
  const q = useQuery(qk.events(fromDate, days), (db) => fetchEvents(db, from, to, tz));
  const pending = usePendingMutations();
  const events = useMemo(
    () => applyPendingMutations<CalendarEventRow>(q.data?.events ?? [], pending, "event").filter((e) => !e.deleted_at),
    [q.data, pending],
  );
  return { ...q, events, overrides: q.data?.overrides ?? [] };
}

export function useSessions(fromDate: string, days: number) {
  const { from, to } = useDateWindow(fromDate, days);
  const q = useQuery(qk.sessions(fromDate, days), (db) => fetchSessions(db, from, to));
  const pending = usePendingMutations();
  const sessions = useMemo(
    () => applyPendingMutations<StudySessionRow>(q.data ?? [], pending, "study_session").filter((s) => !s.deleted_at),
    [q.data, pending],
  );
  return { ...q, sessions };
}

export function useSessionHistory() {
  return useQuery(qk.sessionHistory, (db) => fetchSessionHistory(db), { staleMs: 10 * 60_000 });
}

/** Today's local date in the student's timezone (updates at midnight via useNow). */
export function useToday(): string {
  const tz = useTimeZone();
  const now = useNow(60_000);
  return todayIn(tz, now);
}
