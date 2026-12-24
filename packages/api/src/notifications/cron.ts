/**
 * Notification planning + delivery for the cron endpoint. Plans each student's reminders with
 * @syllo/notifications, upserts them by dedupe_key, cancels obsolete ones, then sends the due
 * ones through Expo push and removes tokens Expo reports as invalid.
 */
import type { Json, NotificationPreferenceRow, SylloClient } from "@syllo/database";
import {
  buildPushMessages,
  DEFAULT_NOTIFICATION_PREFERENCES,
  planNotifications,
  type ExistingNotification,
  type ExpoPushSender,
  type MessageRef,
  type NotificationPreferences,
  type PlannedNotification,
} from "@syllo/notifications";
import type { NotificationCategory } from "@syllo/types";
import { loadPlanningState } from "../planning/state";

export type Renderer = (message: MessageRef, locale: "lv" | "en") => string;

export function toNotificationPreferences(
  rows: readonly NotificationPreferenceRow[],
  prefs: { quiet_hours_enabled: boolean; quiet_hours_start: string; quiet_hours_end: string } | null,
): NotificationPreferences {
  const categories: NotificationPreferences["categories"] = {};
  for (const r of rows) categories[r.category as NotificationCategory] = { enabled: r.enabled, ...(r.lead_minutes != null ? { leadMinutes: [r.lead_minutes] } : {}) };
  return {
    ...DEFAULT_NOTIFICATION_PREFERENCES,
    categories,
    quietHours: prefs ? (prefs.quiet_hours_enabled ? { start: prefs.quiet_hours_start.slice(0, 5), end: prefs.quiet_hours_end.slice(0, 5) } : null) : DEFAULT_NOTIFICATION_PREFERENCES.quietHours,
  };
}

/** Row written to `notifications` for a planned notification (rendered in the student's locale). */
export function notificationRow(n: PlannedNotification, userId: string, render: Renderer, locale: "lv" | "en") {
  const id = (k: string) => (n.data[k] && /^[0-9a-f-]{36}$/i.test(n.data[k]!) ? n.data[k]! : null);
  return {
    user_id: userId,
    category: n.category,
    status: "scheduled" as const,
    title: render(n.title, locale).slice(0, 200) || "Zerrlo",
    body: render(n.body, locale).slice(0, 1000),
    scheduled_for: n.fireAt,
    dedupe_key: n.dedupeKey.slice(0, 200),
    group_key: n.group,
    task_id: id("taskId"),
    study_session_id: id("sessionId"),
    data: { ...n.data, deepLink: n.deepLink, actions: n.actions, priority: n.priority, contentHash: n.contentHash, title: n.title, body: n.body, expiresAt: n.expiresAt } as unknown as Json,
  };
}

export async function planForUser(admin: SylloClient, userId: string, render: Renderer, now = new Date()) {
  const state = await loadPlanningState(admin, userId, { now, horizonDays: 2 });
  const [prefRows, existingRes] = await Promise.all([
    admin.from("notification_preferences").select("*").eq("user_id", userId),
    admin.from("notifications").select("id, dedupe_key, category, scheduled_for, status, data").eq("user_id", userId).gte("scheduled_for", new Date(now.getTime() - 86_400_000).toISOString()),
  ]);
  const existing: ExistingNotification[] = (existingRes.data ?? [])
    .filter((n) => n.dedupe_key)
    .map((n) => ({
      id: n.id,
      dedupeKey: n.dedupe_key!,
      category: n.category as NotificationCategory,
      fireAt: n.scheduled_for,
      status: n.status as ExistingNotification["status"],
      contentHash: ((n.data ?? {}) as { contentHash?: string }).contentHash ?? null,
    }));
  const subjectName = new Map(state.subjects.map((s) => [s.id, s.name] as const));
  const lessons = state.events
    .filter((e) => e.type === "school_lesson")
    .map((e) => ({ id: e.id, subjectName: (e.subjectId && subjectName.get(e.subjectId)) || "", start: e.start.toISOString(), end: e.end.toISOString(), room: state.lessonRows.find((l) => e.id.startsWith(l.id))?.room ?? null }));
  const result = planNotifications({
    now,
    timezone: state.timezone,
    locale: state.locale,
    preferences: toNotificationPreferences((prefRows.data ?? []) as NotificationPreferenceRow[], state.preferencesRow),
    tasks: state.taskRows.map((t) => ({ id: t.id, title: t.title, subjectName: t.subject_id ? (subjectName.get(t.subject_id) ?? null) : null, taskType: t.task_type, status: t.status, dueDate: t.due_date, dueTime: t.due_time?.slice(0, 5) ?? null, completedAt: t.completed_at })),
    lessons,
    sessions: state.sessionRows.map((s) => ({ id: s.id, taskId: s.task_id, title: s.title ?? "", start: s.starts_at, end: s.ends_at, status: s.status })),
    existing,
  });
  const rows = result.toSchedule.map((n) => notificationRow(n, userId, render, state.locale));
  if (rows.length) {
    const { error } = await admin.from("notifications").upsert(rows, { onConflict: "user_id,dedupe_key" });
    if (error) throw new Error(`notifications.upsert: ${error.message}`);
  }
  if (result.toCancel.length) {
    await admin.from("notifications").update({ status: "cancelled" }).eq("user_id", userId).eq("status", "scheduled").in("dedupe_key", result.toCancel);
  }
  return { scheduled: rows.length, cancelled: result.toCancel.length, dropped: result.dropped.length };
}

/** Sends due scheduled notifications (all users) and records the outcome. */
export async function sendDueNotifications(admin: SylloClient, sender: ExpoPushSender, now = new Date(), limit = 500) {
  const due = (await admin.from("notifications").select("*").eq("status", "scheduled").lte("scheduled_for", now.toISOString()).order("scheduled_for").limit(limit)).data ?? [];
  if (!due.length) return { sent: 0, failed: 0, invalidTokens: 0 };
  const userIds = [...new Set(due.map((n) => n.user_id))];
  const devices = (await admin.from("device_tokens").select("user_id, token, platform, locale").in("user_id", userIds).is("revoked_at", null)).data ?? [];
  let sent = 0;
  let failed = 0;
  let invalid = 0;
  for (const n of due) {
    const data = (n.data ?? {}) as Record<string, unknown>;
    const expiresAt = typeof data.expiresAt === "string" ? data.expiresAt : null;
    if (expiresAt && Date.parse(expiresAt) < now.getTime()) {
      await admin.from("notifications").update({ status: "cancelled", error: "expired" }).eq("id", n.id);
      continue;
    }
    const userDevices = devices.filter((d) => d.user_id === n.user_id && (d.platform === "ios" || d.platform === "android")).map((d) => ({ token: d.token, platform: d.platform as "ios" | "android" }));
    if (!userDevices.length) {
      // No phone registered: the notification stays visible in the in-app inbox only.
      await admin.from("notifications").update({ status: "sent", sent_at: now.toISOString(), error: "no_devices" }).eq("id", n.id);
      continue;
    }
    const planned = {
      dedupeKey: n.dedupe_key ?? n.id,
      category: n.category,
      fireAt: n.scheduled_for,
      title: { key: "__raw" },
      body: { key: "__raw" },
      deepLink: typeof data.deepLink === "string" ? data.deepLink : "zerrlo://",
      group: n.group_key ?? n.category,
      actions: Array.isArray(data.actions) ? (data.actions as PlannedNotification["actions"]) : ["open"],
      priority: (data.priority as PlannedNotification["priority"]) ?? "normal",
      shiftedByQuietHours: false,
      expiresAt,
      data: Object.fromEntries(Object.entries(data).filter(([, v]) => typeof v === "string")) as Record<string, string>,
      contentHash: "",
    } as PlannedNotification;
    const messages = buildPushMessages(planned, userDevices, (m) => (m === planned.title ? n.title : (n.body ?? "")), "lv", now);
    const res = await sender.send(messages);
    invalid += res.invalidTokens.length;
    if (res.invalidTokens.length) await admin.from("device_tokens").update({ revoked_at: now.toISOString() }).in("token", res.invalidTokens);
    if (res.retry.length === messages.length && messages.length > 0) continue; // transient: try next run
    const ok = res.tickets.some((t) => t.ticketId);
    await admin.from("notifications").update(ok ? { status: "sent", sent_at: now.toISOString() } : { status: "failed", error: res.tickets.find((t) => t.error)?.error ?? "send_failed" }).eq("id", n.id);
    if (ok) sent++;
    else failed++;
  }
  return { sent, failed, invalidTokens: invalid };
}
