/**
 * Deterministic notification planner. Pure function: given the student's data, preferences and
 * already-scheduled notifications, returns what to schedule and what to cancel.
 *
 * Rules (documented in docs/integrations/README.md#notifications):
 * - Every notification has a deterministic `dedupeKey`; the same key is never scheduled twice and
 *   never re-sent once delivered (cross-device: one logical notification per user, fanned out to
 *   all devices by the sender).
 * - Keys embed the relevant date/time, so changing a deadline or completing a task makes the old
 *   key obsolete → it is cancelled.
 * - Quiet hours: "shiftable" categories move to the end of quiet hours unless that is too late to
 *   be useful (after the deadline/lesson/session start) → dropped; non-shiftable categories
 *   (upcoming_lesson, evening_summary, weekly_report) are dropped.
 * - Caps: per-category daily caps, then a global daily cap per local day (already-sent ones
 *   count), keeping the highest-priority / earliest notifications.
 * - All "local" maths uses the student's IANA time zone and is DST-safe.
 */
import { ASSESSMENT_TASK_TYPES, type NotificationCategory } from "@syllo/types";
import { categoryPreference } from "./preferences";
import { addDays, isoWeekKey, localParts, parseHm, zonedInstant } from "./time";
import type {
  DropReason,
  ExistingNotification,
  MessageRef,
  NotificationAction,
  NotificationPreferences,
  NotificationPriority,
  PlannedNotification,
  PlanNotificationsInput,
  PlanNotificationsResult,
} from "./types";

interface Candidate extends PlannedNotification {
  /** After this instant the notification is useless (deadline, lesson start…). */
  latestUseful: Date | null;
  shiftable: boolean;
}

const PRIORITY_RANK: Record<NotificationPriority, number> = { high: 0, normal: 1, low: 2 };
const MINUTE = 60_000;
const OPEN_TASK = new Set(["todo", "in_progress"]);

function fnv(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

function relativeBody(base: string, fireDate: string, targetDate: string, params: Record<string, string | number>): MessageRef {
  const days = Math.round((Date.parse(`${targetDate}T00:00:00Z`) - Date.parse(`${fireDate}T00:00:00Z`)) / 86_400_000);
  if (days <= 0) return { key: `${base}.today`, params };
  if (days === 1) return { key: `${base}.tomorrow`, params };
  return { key: `${base}.inDays`, params: { ...params, days } };
}

export function isInQuietHours(instant: Date, timezone: string, quiet: NotificationPreferences["quietHours"]): boolean {
  if (!quiet) return false;
  const m = localParts(instant, timezone).minutes;
  const s = parseHm(quiet.start);
  const e = parseHm(quiet.end);
  if (s === e) return false;
  return s < e ? m >= s && m < e : m >= s || m < e;
}

/** First instant after `instant` at which quiet hours end (local end time, DST-safe). */
export function quietHoursEnd(instant: Date, timezone: string, quiet: NonNullable<NotificationPreferences["quietHours"]>): Date {
  const local = localParts(instant, timezone);
  const endToday = zonedInstant(local.date, quiet.end, timezone);
  return endToday.getTime() > instant.getTime() ? endToday : zonedInstant(addDays(local.date, 1), quiet.end, timezone);
}

export function planNotifications(input: PlanNotificationsInput): PlanNotificationsResult {
  const now = input.now instanceof Date ? input.now : new Date(input.now);
  const tz = input.timezone;
  const prefs = input.preferences;
  const horizonEnd = new Date(now.getTime() + (input.horizonHours ?? 48) * 3_600_000);
  const today = localParts(now, tz).date;
  const lastDay = localParts(horizonEnd, tz).date;
  const scheduledExisting = input.existing.filter((e) => e.status === "scheduled");

  if (!prefs.enabled) {
    return { toSchedule: [], toCancel: scheduledExisting.map((e) => e.id), dropped: [] };
  }

  const candidates: Candidate[] = [];
  const pref = (c: NotificationCategory) => categoryPreference(prefs, c);
  const add = (c: Omit<Candidate, "contentHash">) => {
    candidates.push({ ...c, contentHash: fnv(JSON.stringify([c.title, c.body, c.deepLink, c.actions])) });
  };
  const dueInstant = (date: string, time: string | null) => zonedInstant(date, time ?? prefs.defaultDueTime, tz);
  const iso = (d: Date) => d.toISOString();

  // Combined assessments: assessment-type tasks + standalone assessments.
  const assessmentTasks = input.tasks.filter((t) => (ASSESSMENT_TASK_TYPES as readonly string[]).includes(t.taskType));
  const assessments = [
    ...assessmentTasks
      .filter((t) => OPEN_TASK.has(t.status) && t.dueDate)
      .map((t) => ({ id: t.id, taskId: t.id as string | null, title: t.title, subjectName: t.subjectName, date: t.dueDate!, time: t.dueTime })),
    ...(input.assessments ?? [])
      .filter((a) => !a.completed && !(a.taskId && assessmentTasks.some((t) => t.id === a.taskId)))
      .map((a) => ({ id: a.id, taskId: a.taskId, title: a.title, subjectName: a.subjectName, date: a.date, time: a.time })),
  ];

  // ── homework_deadline ──
  const hw = pref("homework_deadline");
  if (hw.enabled) {
    for (const t of input.tasks) {
      if (!OPEN_TASK.has(t.status) || !t.dueDate || (ASSESSMENT_TASK_TYPES as readonly string[]).includes(t.taskType)) continue;
      const deadline = dueInstant(t.dueDate, t.dueTime);
      const leads = [...(hw.leadMinutes ?? [])].sort((a, b) => b - a);
      leads.forEach((lead, i) => {
        const fireAt = new Date(deadline.getTime() - lead * MINUTE);
        const params = { title: t.title, subject: t.subjectName ?? "", dueDate: t.dueDate!, dueTime: t.dueTime ?? "" };
        add({
          dedupeKey: `homework_deadline:${t.id}:${t.dueDate}${t.dueTime ? `T${t.dueTime}` : ""}:${lead}`,
          category: "homework_deadline",
          fireAt: iso(fireAt),
          title: { key: "notifications.homework_deadline.title", params: { title: t.title } },
          body: relativeBody("notifications.homework_deadline.body", localParts(fireAt, tz).date, t.dueDate!, params),
          deepLink: `zerrlo://tasks/${t.id}`,
          group: `task:${t.id}`,
          actions: ["complete", "snooze"],
          priority: i === leads.length - 1 ? "high" : "normal",
          shiftedByQuietHours: false,
          expiresAt: iso(deadline),
          data: { taskId: t.id },
          latestUseful: deadline,
          shiftable: true,
        });
      });
    }
  }

  // ── assessment_reminder ──
  const ar = pref("assessment_reminder");
  if (ar.enabled) {
    for (const a of assessments) {
      const at = dueInstant(a.date, a.time);
      const leads = [...(ar.leadMinutes ?? [])].sort((x, y) => y - x);
      leads.forEach((lead, i) => {
        const fireAt = new Date(at.getTime() - lead * MINUTE);
        add({
          dedupeKey: `assessment_reminder:${a.id}:${a.date}${a.time ? `T${a.time}` : ""}:${lead}`,
          category: "assessment_reminder",
          fireAt: iso(fireAt),
          title: { key: "notifications.assessment_reminder.title", params: { title: a.title } },
          body: relativeBody("notifications.assessment_reminder.body", localParts(fireAt, tz).date, a.date, { title: a.title, subject: a.subjectName ?? "", date: a.date }),
          deepLink: a.taskId ? `zerrlo://tasks/${a.taskId}` : `zerrlo://calendar?date=${a.date}`,
          group: a.taskId ? `task:${a.taskId}` : "assessments",
          actions: ["open", "snooze"],
          priority: i === leads.length - 1 ? "high" : "normal",
          shiftedByQuietHours: false,
          expiresAt: iso(at),
          data: { ...(a.taskId ? { taskId: a.taskId } : {}), assessmentId: a.id },
          latestUseful: at,
          shiftable: true,
        });
      });
    }
  }

  // ── study_session_reminder & missed_study_session ──
  const ss = pref("study_session_reminder");
  const ms = pref("missed_study_session");
  for (const s of input.sessions) {
    const start = new Date(s.start);
    const end = new Date(s.end);
    if (ss.enabled && s.status === "planned" && start > now) {
      for (const lead of ss.leadMinutes ?? []) {
        add({
          dedupeKey: `study_session_reminder:${s.id}:${s.start}:${lead}`,
          category: "study_session_reminder",
          fireAt: iso(new Date(start.getTime() - lead * MINUTE)),
          title: { key: "notifications.study_session_reminder.title", params: { title: s.title } },
          body: { key: "notifications.study_session_reminder.body", params: { title: s.title, time: localParts(start, tz).time, minutes: lead } },
          deepLink: `zerrlo://sessions/${s.id}`,
          group: "study",
          actions: ["start_session", "snooze"],
          priority: "normal",
          shiftedByQuietHours: false,
          expiresAt: iso(end),
          data: { sessionId: s.id, ...(s.taskId ? { taskId: s.taskId } : {}) },
          latestUseful: start,
          shiftable: true,
        });
      }
    }
    const missed = (s.status === "planned" || s.status === "missed") && end <= new Date(now.getTime() + 0) && now.getTime() - end.getTime() <= 24 * 3_600_000;
    const missedSoon = s.status === "planned" && end > now && end <= horizonEnd;
    if (ms.enabled && (missed || missedSoon)) {
      // Fires 15 min after the planned end (or now if that already passed); cancelled automatically
      // if the session is completed/started before then (key disappears from the plan).
      const fireAt = new Date(Math.max(now.getTime(), end.getTime() + 15 * MINUTE));
      add({
        dedupeKey: `missed_study_session:${s.id}`,
        category: "missed_study_session",
        fireAt: iso(fireAt),
        title: { key: "notifications.missed_study_session.title", params: { title: s.title } },
        body: { key: "notifications.missed_study_session.body", params: { title: s.title } },
        deepLink: `zerrlo://sessions/${s.id}?action=reschedule`,
        group: "study",
        actions: ["reschedule"],
        priority: "normal",
        shiftedByQuietHours: false,
        expiresAt: iso(new Date(end.getTime() + 24 * 3_600_000)),
        data: { sessionId: s.id },
        latestUseful: new Date(end.getTime() + 24 * 3_600_000),
        shiftable: true,
      });
    }
  }

  // ── upcoming_lesson ──
  const ul = pref("upcoming_lesson");
  if (ul.enabled) {
    for (const l of input.lessons) {
      const start = new Date(l.start);
      if (l.cancelled || start <= now) continue;
      for (const lead of ul.leadMinutes ?? []) {
        add({
          dedupeKey: `upcoming_lesson:${l.id}:${l.start}:${lead}`,
          category: "upcoming_lesson",
          fireAt: iso(new Date(start.getTime() - lead * MINUTE)),
          title: { key: "notifications.upcoming_lesson.title", params: { subject: l.subjectName } },
          body: { key: l.room ? "notifications.upcoming_lesson.bodyRoom" : "notifications.upcoming_lesson.body", params: { subject: l.subjectName, time: localParts(start, tz).time, room: l.room ?? "", minutes: lead } },
          deepLink: `zerrlo://calendar?date=${localParts(start, tz).date}`,
          group: "lessons",
          actions: ["open"],
          priority: "low",
          shiftedByQuietHours: false,
          expiresAt: iso(start),
          data: { lessonId: l.id },
          latestUseful: start,
          shiftable: false,
        });
      }
    }
  }

  // ── schedule_conflict ──
  if (pref("schedule_conflict").enabled) {
    for (const c of input.conflicts ?? []) {
      const start = new Date(c.start);
      if (start <= now) continue;
      add({
        dedupeKey: `schedule_conflict:${c.id}`,
        category: "schedule_conflict",
        fireAt: iso(now),
        title: { key: "notifications.schedule_conflict.title" },
        body: { key: "notifications.schedule_conflict.body", params: { first: c.titles[0], second: c.titles[1], date: c.date, time: localParts(start, tz).time } },
        deepLink: `zerrlo://calendar?date=${c.date}&conflict=${c.id}`,
        group: "schedule",
        actions: ["open"],
        priority: "high",
        shiftedByQuietHours: false,
        expiresAt: iso(start),
        data: { conflictId: c.id },
        latestUseful: start,
        shiftable: true,
      });
    }
  }

  // ── new_imported_assignment / updated_assignment ──
  const recent = (input.assignmentChanges ?? []).filter((c) => now.getTime() - Date.parse(c.at) <= 24 * 3_600_000);
  if (pref("new_imported_assignment").enabled) {
    const batches = new Map<string, typeof recent>();
    for (const c of recent.filter((x) => x.kind === "new")) {
      const k = c.batchId ?? `task:${c.taskId}`;
      batches.set(k, [...(batches.get(k) ?? []), c]);
    }
    for (const [batch, items] of batches) {
      const single = items.length === 1 ? items[0]! : null;
      add({
        dedupeKey: single && !single.batchId ? `new_imported_assignment:${single.taskId}` : `new_imported_assignment:${batch}`,
        category: "new_imported_assignment",
        fireAt: iso(now),
        title: { key: "notifications.new_imported_assignment.title" },
        body: single
          ? { key: "notifications.new_imported_assignment.bodySingle", params: { title: single.title, subject: single.subjectName ?? "" } }
          : { key: "notifications.new_imported_assignment.bodyMany", params: { count: items.length } },
        deepLink: single ? `zerrlo://tasks/${single.taskId}` : `zerrlo://imports/${batch}`,
        group: "imports",
        actions: ["open"],
        priority: "normal",
        shiftedByQuietHours: false,
        expiresAt: null,
        data: single ? { taskId: single.taskId } : { batchId: batch },
        latestUseful: null,
        shiftable: true,
      });
    }
  }
  if (pref("updated_assignment").enabled) {
    for (const c of recent.filter((x) => x.kind === "updated")) {
      add({
        dedupeKey: `updated_assignment:${c.taskId}:${c.version}`,
        category: "updated_assignment",
        fireAt: iso(now),
        title: { key: "notifications.updated_assignment.title", params: { title: c.title } },
        body: { key: "notifications.updated_assignment.body", params: { title: c.title, subject: c.subjectName ?? "" } },
        deepLink: `zerrlo://tasks/${c.taskId}`,
        group: `task:${c.taskId}`,
        actions: ["open"],
        priority: "normal",
        shiftedByQuietHours: false,
        expiresAt: null,
        data: { taskId: c.taskId },
        latestUseful: null,
        shiftable: true,
      });
    }
  }

  // ── preparation_recommendation ──
  const pr = pref("preparation_recommendation");
  if (pr.enabled) {
    for (const r of input.recommendations ?? []) {
      let fireAt = r.fireAt ? new Date(r.fireAt) : zonedInstant(today, pr.time ?? "17:00", tz);
      if (!r.fireAt && fireAt <= now) fireAt = zonedInstant(addDays(today, 1), pr.time ?? "17:00", tz);
      add({
        dedupeKey: `preparation_recommendation:${r.id}`,
        category: "preparation_recommendation",
        fireAt: iso(fireAt),
        title: { key: "notifications.preparation_recommendation.title" },
        body: { key: "notifications.preparation_recommendation.body", params: { title: r.title } },
        deepLink: r.taskId ? `zerrlo://tasks/${r.taskId}` : "zerrlo://today",
        group: "recommendations",
        actions: ["open"],
        priority: "low",
        shiftedByQuietHours: false,
        expiresAt: null,
        data: { recommendationId: r.id, ...(r.taskId ? { taskId: r.taskId } : {}) },
        latestUseful: null,
        shiftable: true,
      });
    }
  }

  // ── daily: morning_briefing, evening_summary, weekly_report ──
  const mb = pref("morning_briefing");
  const es = pref("evening_summary");
  const wr = pref("weekly_report");
  const lessonsOn = (d: string) =>
    input.lessons.filter((l) => !l.cancelled && localParts(new Date(l.start), tz).date === d).sort((a, b) => a.start.localeCompare(b.start));
  const openTasksDue = (d: string) => input.tasks.filter((t) => OPEN_TASK.has(t.status) && t.dueDate === d);
  const assessmentsOn = (d: string) => assessments.filter((a) => a.date === d);

  for (let d = today; d <= lastDay; d = addDays(d, 1)) {
    if (mb.enabled) {
      const lessons = lessonsOn(d);
      const tests = assessmentsOn(d);
      const due = openTasksDue(d).filter((t) => !(ASSESSMENT_TASK_TYPES as readonly string[]).includes(t.taskType));
      if (lessons.length || tests.length || due.length) {
        const fireAt = zonedInstant(d, mb.time ?? "07:15", tz);
        const firstTest = tests.map((t) => t.time).filter((t): t is string => Boolean(t)).sort()[0] ?? null;
        const firstLesson = lessons[0] ? localParts(new Date(lessons[0].start), tz).time : null;
        add({
          dedupeKey: `morning_briefing:${d}`,
          category: "morning_briefing",
          fireAt: iso(fireAt),
          title: { key: "notifications.morning_briefing.title" },
          body: {
            key: tests.length ? "notifications.morning_briefing.bodyWithTest" : "notifications.morning_briefing.body",
            params: {
              lessonCount: lessons.length,
              firstLessonTime: firstLesson ?? "",
              testCount: tests.length,
              firstTestTime: firstTest ?? "",
              firstTestTitle: tests[0]?.title ?? "",
              dueTodayCount: due.length,
            },
          },
          deepLink: "zerrlo://today",
          group: "daily",
          actions: ["open"],
          priority: "normal",
          shiftedByQuietHours: false,
          expiresAt: iso(zonedInstant(d, "12:00", tz)),
          data: { date: d },
          latestUseful: lessons[0] ? new Date(lessons[0].start) : zonedInstant(d, "12:00", tz),
          shiftable: true,
        });
      }
    }
    if (es.enabled) {
      const tomorrow = addDays(d, 1);
      const due = openTasksDue(tomorrow).filter((t) => !(ASSESSMENT_TASK_TYPES as readonly string[]).includes(t.taskType)).length;
      const tests = assessmentsOn(tomorrow).length;
      const sessions = input.sessions.filter((s) => s.status === "planned" && localParts(new Date(s.start), tz).date === tomorrow).length;
      const completedToday = input.tasks.filter((t) => t.completedAt && localParts(new Date(t.completedAt), tz).date === d).length;
      if (due || tests || sessions) {
        add({
          dedupeKey: `evening_summary:${d}`,
          category: "evening_summary",
          fireAt: iso(zonedInstant(d, es.time ?? "20:00", tz)),
          title: { key: "notifications.evening_summary.title" },
          body: { key: "notifications.evening_summary.body", params: { dueTomorrowCount: due, testsTomorrowCount: tests, sessionsTomorrowCount: sessions, completedTodayCount: completedToday } },
          deepLink: `zerrlo://calendar?date=${tomorrow}`,
          group: "daily",
          actions: ["open"],
          priority: "low",
          shiftedByQuietHours: false,
          expiresAt: iso(zonedInstant(tomorrow, "00:00", tz)),
          data: { date: d },
          latestUseful: zonedInstant(tomorrow, "00:00", tz),
          shiftable: false,
        });
      }
    }
    if (wr.enabled && localParts(zonedInstant(d, "12:00", tz), tz).isoWeekday === 7) {
      const nextWeek = assessments.filter((a) => a.date > d && a.date <= addDays(d, 7)).length;
      add({
        dedupeKey: `weekly_report:${isoWeekKey(d)}`,
        category: "weekly_report",
        fireAt: iso(zonedInstant(d, wr.time ?? "18:00", tz)),
        title: { key: "notifications.weekly_report.title" },
        body: {
          key: "notifications.weekly_report.body",
          params: { completedTasks: input.weeklyStats?.completedTasks ?? 0, studyMinutes: input.weeklyStats?.studyMinutes ?? 0, upcomingAssessments: nextWeek },
        },
        deepLink: `zerrlo://reports/weekly?week=${isoWeekKey(d)}`,
        group: "reports",
        actions: ["open"],
        priority: "low",
        shiftedByQuietHours: false,
        expiresAt: null,
        data: { week: isoWeekKey(d) },
        latestUseful: zonedInstant(addDays(d, 1), "00:00", tz),
        shiftable: false,
      });
    }
  }

  return finalise(candidates, input.existing, scheduledExisting, prefs, tz, now, horizonEnd);
}

function finalise(
  candidates: Candidate[],
  existing: readonly ExistingNotification[],
  scheduledExisting: readonly ExistingNotification[],
  prefs: NotificationPreferences,
  tz: string,
  now: Date,
  horizonEnd: Date,
): PlanNotificationsResult {
  const dropped: PlanNotificationsResult["dropped"] = [];
  const drop = (c: Candidate, reason: DropReason) => dropped.push({ dedupeKey: c.dedupeKey, reason });
  const sentKeys = new Set(existing.filter((e) => e.status === "sent").map((e) => e.dedupeKey));
  const pendingByKey = new Map(scheduledExisting.map((e) => [e.dedupeKey, e]));
  /** Keys that are still relevant (even if outside the horizon) — anything else is obsolete. */
  const validKeys = new Set<string>();
  const kept: Candidate[] = [];
  const graceMs = 2 * MINUTE;

  // Unique keys (first wins).
  const seen = new Set<string>();
  for (const c of candidates) {
    if (seen.has(c.dedupeKey)) continue;
    seen.add(c.dedupeKey);
    if (sentKeys.has(c.dedupeKey)) {
      drop(c, "already_sent");
      continue;
    }
    let fireAt = new Date(c.fireAt);
    if (fireAt.getTime() < now.getTime() - graceMs) {
      // Its time passed: keep a still-pending stored copy (dispatcher handles it), else drop.
      if (pendingByKey.has(c.dedupeKey)) validKeys.add(c.dedupeKey);
      drop(c, "in_past");
      continue;
    }
    if (fireAt < now) fireAt = now;
    validKeys.add(c.dedupeKey);
    if (fireAt > horizonEnd) continue; // planned in a later run

    let shifted = false;
    if (isInQuietHours(fireAt, tz, prefs.quietHours)) {
      const end = prefs.quietHours ? quietHoursEnd(fireAt, tz, prefs.quietHours) : fireAt;
      if (!c.shiftable || (c.latestUseful && end >= c.latestUseful)) {
        validKeys.delete(c.dedupeKey);
        drop(c, "quiet_hours");
        continue;
      }
      fireAt = end;
      shifted = true;
    }
    kept.push({ ...c, fireAt: fireAt.toISOString(), shiftedByQuietHours: shifted });
  }

  // Caps per local day.
  const byPriority = (a: Candidate, b: Candidate) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || a.fireAt.localeCompare(b.fireAt);
  kept.sort(byPriority);
  const sentPerDay = new Map<string, number>();
  for (const e of existing) {
    if (e.status !== "sent") continue;
    const d = localParts(new Date(e.fireAt), tz).date;
    sentPerDay.set(d, (sentPerDay.get(d) ?? 0) + 1);
  }
  const perDay = new Map<string, number>(sentPerDay);
  const perCategoryDay = new Map<string, number>();
  const final: Candidate[] = [];
  for (const c of kept) {
    const d = localParts(new Date(c.fireAt), tz).date;
    const catCap = categoryPreference(prefs, c.category).dailyCap;
    const ck = `${c.category}:${d}`;
    if (catCap !== undefined && (perCategoryDay.get(ck) ?? 0) >= catCap) {
      validKeys.delete(c.dedupeKey);
      drop(c, "category_cap");
      continue;
    }
    if ((perDay.get(d) ?? 0) >= prefs.dailyCap) {
      validKeys.delete(c.dedupeKey);
      drop(c, "daily_cap");
      continue;
    }
    perCategoryDay.set(ck, (perCategoryDay.get(ck) ?? 0) + 1);
    perDay.set(d, (perDay.get(d) ?? 0) + 1);
    final.push(c);
  }

  // Diff against stored notifications.
  const toSchedule: PlannedNotification[] = [];
  const toCancel = new Set<string>();
  const finalKeys = new Set(final.map((c) => c.dedupeKey));
  for (const c of final.sort((a, b) => a.fireAt.localeCompare(b.fireAt))) {
    const existingSame = pendingByKey.get(c.dedupeKey);
    const { latestUseful: _l, shiftable: _s, ...planned } = c;
    if (existingSame) {
      const unchanged = existingSame.fireAt === c.fireAt && (existingSame.contentHash ?? c.contentHash) === c.contentHash;
      if (unchanged) continue;
      toCancel.add(existingSame.id);
    }
    toSchedule.push(planned);
  }
  for (const e of scheduledExisting) {
    if (finalKeys.has(e.dedupeKey)) continue;
    if (!validKeys.has(e.dedupeKey)) toCancel.add(e.id);
  }
  return { toSchedule, toCancel: [...toCancel], dropped };
}
