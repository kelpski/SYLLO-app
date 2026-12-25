import { describe, expect, it } from "vitest";
import { DEFAULT_NOTIFICATION_PREFERENCES } from "../src/preferences";
import { isInQuietHours, planNotifications, quietHoursEnd } from "../src/planner";
import { isoWeekKey, zonedInstant } from "../src/time";
import type { ExistingNotification, NotificationPreferences, PlanNotificationsInput, PlannerTask } from "../src/types";

const TZ = "Europe/Riga";

function task(over: Partial<PlannerTask> = {}): PlannerTask {
  return { id: "t1", title: "MD fizikā", subjectName: "Fizika", taskType: "homework", status: "todo", dueDate: "2026-12-23", dueTime: null, ...over };
}

function plan(over: Partial<PlanNotificationsInput> = {}) {
  return planNotifications({
    now: "2026-12-22T08:00:00Z", // 10:00 Riga, Tuesday
    timezone: TZ,
    locale: "lv",
    preferences: DEFAULT_NOTIFICATION_PREFERENCES,
    tasks: [],
    lessons: [],
    sessions: [],
    existing: [],
    ...over,
  });
}

const keys = (r: { toSchedule: Array<{ dedupeKey: string }> }) => r.toSchedule.map((n) => n.dedupeKey);

describe("homework deadlines", () => {
  it("schedules evening-before and same-morning reminders with deep links and actions", () => {
    const r = plan({ tasks: [task()] });
    const hw = r.toSchedule.filter((n) => n.category === "homework_deadline");
    expect(hw.map((n) => [n.dedupeKey, n.fireAt])).toEqual([
      ["homework_deadline:t1:2026-12-23:780", "2026-12-22T17:00:00.000Z"], // 19:00 Riga
      ["homework_deadline:t1:2026-12-23:60", "2026-12-23T05:00:00.000Z"], // 07:00 Riga
    ]);
    expect(hw[0]).toMatchObject({
      deepLink: "werloo://tasks/t1",
      group: "task:t1",
      actions: ["complete", "snooze"],
      body: { key: "notifications.homework_deadline.body.tomorrow" },
      priority: "normal",
    });
    expect(hw[1]).toMatchObject({ body: { key: "notifications.homework_deadline.body.today" }, priority: "high" });
  });

  it("cancels reminders when the task is completed", () => {
    const first = plan({ tasks: [task()] });
    const existing: ExistingNotification[] = first.toSchedule.map((n, i) => ({ id: `n${i}`, dedupeKey: n.dedupeKey, category: n.category, fireAt: n.fireAt, status: "scheduled", contentHash: n.contentHash }));
    const second = plan({ tasks: [task({ status: "completed" })], existing });
    expect(second.toSchedule.filter((n) => n.category === "homework_deadline")).toEqual([]);
    expect(second.toCancel).toEqual(expect.arrayContaining(existing.filter((e) => e.category === "homework_deadline").map((e) => e.id)));
    // Briefing/summary that only existed because of this task are obsolete too.
    expect(second.toCancel.sort()).toEqual(existing.map((e) => e.id).sort());
  });

  it("replaces reminders when the deadline changes", () => {
    const first = plan({ tasks: [task()] });
    const existing: ExistingNotification[] = first.toSchedule.map((n, i) => ({ id: `n${i}`, dedupeKey: n.dedupeKey, category: n.category, fireAt: n.fireAt, status: "scheduled", contentHash: n.contentHash }));
    const second = plan({ tasks: [task({ dueDate: "2026-12-24", dueTime: "14:00" })], existing, horizonHours: 72 });
    expect(keys(second).filter((k) => k.startsWith("homework"))).toEqual(["homework_deadline:t1:2026-12-24T14:00:780", "homework_deadline:t1:2026-12-24T14:00:60"]);
    expect(second.toCancel).toEqual(expect.arrayContaining(["n0", "n1"]));
  });

  it("never schedules duplicates and does not reschedule unchanged ones", () => {
    const first = plan({ tasks: [task(), task()] });
    expect(new Set(keys(first)).size).toBe(keys(first).length);
    const existing: ExistingNotification[] = first.toSchedule.map((n, i) => ({ id: `n${i}`, dedupeKey: n.dedupeKey, category: n.category, fireAt: n.fireAt, status: "scheduled", contentHash: n.contentHash }));
    const again = plan({ tasks: [task(), task()], existing });
    expect(again.toSchedule).toEqual([]);
    expect(again.toCancel).toEqual([]);
  });

  it("does not re-send a delivered notification", () => {
    const sent: ExistingNotification[] = [{ id: "s1", dedupeKey: "homework_deadline:t1:2026-12-23:780", category: "homework_deadline", fireAt: "2026-12-22T17:00:00.000Z", status: "sent" }];
    const r = plan({ tasks: [task()], existing: sent });
    expect(keys(r)).not.toContain("homework_deadline:t1:2026-12-23:780");
    expect(r.dropped).toContainEqual({ dedupeKey: "homework_deadline:t1:2026-12-23:780", reason: "already_sent" });
  });
});

describe("quiet hours", () => {
  it("detects windows that wrap midnight", () => {
    const q = { start: "22:00", end: "07:00" };
    expect(isInQuietHours(new Date("2026-12-22T21:30:00Z"), TZ, q)).toBe(true); // 23:30
    expect(isInQuietHours(new Date("2026-12-22T04:59:00Z"), TZ, q)).toBe(true); // 06:59
    expect(isInQuietHours(new Date("2026-12-22T05:00:00Z"), TZ, q)).toBe(false); // 07:00
    expect(quietHoursEnd(new Date("2026-12-22T21:30:00Z"), TZ, q).toISOString()).toBe("2026-12-23T05:00:00.000Z");
  });

  it("shifts shiftable reminders to the end of quiet hours", () => {
    // due 07:30 → lead 60 = 06:30 (quiet) → shifted to 07:00 (< deadline) ✓
    const r = plan({ tasks: [task({ dueTime: "07:30" })] });
    const morning = r.toSchedule.find((n) => n.dedupeKey.endsWith(":60"))!;
    expect(morning).toMatchObject({ fireAt: "2026-12-23T05:00:00.000Z", shiftedByQuietHours: true });
  });

  it("drops reminders whose shifted time would be after the deadline", () => {
    const r = plan({ tasks: [task({ dueTime: "06:45" })] });
    expect(r.dropped).toContainEqual({ dedupeKey: "homework_deadline:t1:2026-12-23T06:45:60", reason: "quiet_hours" });
  });

  it("drops non-shiftable categories in quiet hours", () => {
    const prefs: NotificationPreferences = { ...DEFAULT_NOTIFICATION_PREFERENCES, categories: { evening_summary: { time: "22:30" } } };
    const r = plan({ preferences: prefs, tasks: [task()] });
    expect(r.dropped.find((d) => d.dedupeKey === "evening_summary:2026-12-22")?.reason).toBe("quiet_hours");
  });
});

describe("DST", () => {
  it("keeps local times on the spring-forward day (Europe/Riga 2027-03-28)", () => {
    const r = planNotifications({
      now: "2027-03-27T12:00:00Z",
      timezone: TZ,
      locale: "lv",
      preferences: DEFAULT_NOTIFICATION_PREFERENCES,
      tasks: [task({ dueDate: "2027-03-29" })],
      lessons: [{ id: "l1", subjectName: "Matemātika", start: "2027-03-29T05:30:00Z", end: "2027-03-29T06:10:00Z", room: "12" }],
      sessions: [],
      existing: [],
    });
    const hw = r.toSchedule.filter((n) => n.category === "homework_deadline");
    // 08:00 EEST (UTC+3) = 05:00Z; 13 h before = 2027-03-28 16:00Z = 19:00 EEST.
    expect(hw[0]!.fireAt).toBe("2027-03-28T16:00:00.000Z");
    expect(hw[1]!.fireAt).toBe("2027-03-29T04:00:00.000Z");
    const mb = r.toSchedule.find((n) => n.dedupeKey === "morning_briefing:2027-03-29")!;
    expect(mb.fireAt).toBe("2027-03-29T04:15:00.000Z"); // 07:15 EEST
  });

  it("handles the autumn fall-back day (2026-10-25)", () => {
    expect(zonedInstant("2026-10-25", "07:15", TZ).toISOString()).toBe("2026-10-25T05:15:00.000Z"); // EET
    expect(zonedInstant("2026-10-24", "07:15", TZ).toISOString()).toBe("2026-10-24T04:15:00.000Z"); // EEST
    expect(zonedInstant("2026-10-25", "03:30", TZ).toISOString()).toBe("2026-10-25T00:30:00.000Z"); // ambiguous → earlier
    expect(zonedInstant("2027-03-28", "03:30", TZ).toISOString()).toBe("2027-03-28T01:30:00.000Z"); // gap → 04:30 EEST
  });
});

describe("caps", () => {
  it("enforces the daily cap keeping high-priority notifications", () => {
    const tasks = Array.from({ length: 10 }, (_, i) => task({ id: `t${i}`, title: `Task ${i}` }));
    const prefs: NotificationPreferences = { ...DEFAULT_NOTIFICATION_PREFERENCES, dailyCap: 3 };
    const r = plan({ tasks, preferences: prefs });
    const perDay = new Map<string, number>();
    for (const n of r.toSchedule) {
      const d = new Date(new Date(n.fireAt).getTime() + 2 * 3_600_000).toISOString().slice(0, 10);
      perDay.set(d, (perDay.get(d) ?? 0) + 1);
    }
    for (const count of perDay.values()) expect(count).toBeLessThanOrEqual(3);
    expect(r.dropped.some((d) => d.reason === "daily_cap")).toBe(true);
    const dec23 = r.toSchedule.filter((n) => n.fireAt.startsWith("2026-12-23"));
    expect(dec23.every((n) => n.priority === "high")).toBe(true);
  });

  it("counts already-sent notifications towards the cap", () => {
    const prefs: NotificationPreferences = { ...DEFAULT_NOTIFICATION_PREFERENCES, dailyCap: 1 };
    const sent: ExistingNotification[] = [{ id: "x", dedupeKey: "other", category: "morning_briefing", fireAt: "2026-12-22T05:15:00Z", status: "sent" }];
    const r = plan({ tasks: [task()], preferences: prefs, existing: sent });
    expect(r.toSchedule.some((n) => n.fireAt.startsWith("2026-12-22"))).toBe(false);
  });

  it("applies per-category caps and groups import batches", () => {
    const changes = Array.from({ length: 5 }, (_, i) => ({ kind: "new" as const, taskId: `n${i}`, title: `Imported ${i}`, subjectName: null, batchId: "b1", version: "1", at: "2026-12-22T07:50:00Z" }));
    const r = plan({ assignmentChanges: [...changes, { kind: "new", taskId: "solo", title: "Solo", subjectName: "Bio", batchId: null, version: "1", at: "2026-12-22T07:55:00Z" }] });
    const imports = r.toSchedule.filter((n) => n.category === "new_imported_assignment");
    expect(imports.map((n) => [n.dedupeKey, n.body.key, n.deepLink])).toEqual([
      ["new_imported_assignment:b1", "notifications.new_imported_assignment.bodyMany", "werloo://imports/b1"],
      ["new_imported_assignment:solo", "notifications.new_imported_assignment.bodySingle", "werloo://tasks/solo"],
    ]);
    expect(imports[0]!.body.params).toEqual({ count: 5 });
    const recs = plan({ recommendations: [{ id: "r1", taskId: null, title: "A" }, { id: "r2", taskId: null, title: "B" }] });
    expect(recs.toSchedule.filter((n) => n.category === "preparation_recommendation")).toHaveLength(1);
    expect(recs.dropped).toContainEqual({ dedupeKey: "preparation_recommendation:r2", reason: "category_cap" });
  });
});

describe("other categories", () => {
  it("builds the morning briefing with lesson count and first test time", () => {
    const r = plan({
      now: "2026-12-22T20:00:00Z",
      lessons: [
        { id: "l1", subjectName: "Matemātika", start: "2026-12-23T06:30:00Z", end: "2026-12-23T07:10:00Z", room: null },
        { id: "l2", subjectName: "Fizika", start: "2026-12-23T07:20:00Z", end: "2026-12-23T08:00:00Z", room: null },
      ],
      tasks: [task({ id: "pd", taskType: "test", title: "PD trigonometrijā", dueDate: "2026-12-23", dueTime: "10:20" })],
    });
    const mb = r.toSchedule.find((n) => n.category === "morning_briefing")!;
    expect(mb).toMatchObject({
      dedupeKey: "morning_briefing:2026-12-23",
      fireAt: "2026-12-23T05:15:00.000Z",
      deepLink: "werloo://today",
      body: { key: "notifications.morning_briefing.bodyWithTest", params: { lessonCount: 2, firstLessonTime: "08:30", testCount: 1, firstTestTime: "10:20" } },
    });
    expect(r.toSchedule.some((n) => n.category === "homework_deadline")).toBe(false);
    expect(r.toSchedule.some((n) => n.category === "assessment_reminder")).toBe(false); // in past / quiet
  });

  it("reminds before study sessions and flags missed ones", () => {
    const r = plan({
      sessions: [
        { id: "s1", taskId: "t1", title: "Fizika", start: "2026-12-22T14:00:00Z", end: "2026-12-22T14:45:00Z", status: "planned" },
        { id: "s0", taskId: "t1", title: "Ķīmija", start: "2026-12-22T06:00:00Z", end: "2026-12-22T06:45:00Z", status: "planned" },
        { id: "s2", taskId: null, title: "Done", start: "2026-12-22T15:00:00Z", end: "2026-12-22T15:30:00Z", status: "completed" },
      ],
    });
    expect(r.toSchedule.find((n) => n.dedupeKey === "study_session_reminder:s1:2026-12-22T14:00:00Z:10")?.fireAt).toBe("2026-12-22T13:50:00.000Z");
    expect(r.toSchedule.find((n) => n.dedupeKey === "missed_study_session:s0")).toMatchObject({ fireAt: "2026-12-22T08:00:00.000Z", actions: ["reschedule"] });
    expect(keys(r).some((k) => k.includes("s2"))).toBe(false);
  });

  it("schedules conflict alerts immediately and the weekly report on Sunday", () => {
    const r = plan({
      now: "2026-12-26T10:00:00Z", // Saturday
      horizonHours: 48,
      conflicts: [{ id: "c1", start: "2026-12-27T16:00:00Z", titles: ["Treniņš", "Mācības"], date: "2026-12-27" }],
      weeklyStats: { completedTasks: 7, studyMinutes: 240 },
    });
    expect(r.toSchedule.find((n) => n.category === "schedule_conflict")).toMatchObject({ fireAt: "2026-12-26T10:00:00.000Z", priority: "high" });
    const wr = r.toSchedule.find((n) => n.category === "weekly_report")!;
    expect(wr).toMatchObject({ dedupeKey: `weekly_report:${isoWeekKey("2026-12-27")}`, fireAt: "2026-12-27T16:00:00.000Z" });
    expect(wr.body.params).toMatchObject({ completedTasks: 7, studyMinutes: 240 });
  });

  it("respects disabled categories and the master switch", () => {
    const off: NotificationPreferences = { ...DEFAULT_NOTIFICATION_PREFERENCES, categories: { homework_deadline: { enabled: false } } };
    expect(plan({ tasks: [task()], preferences: off }).toSchedule.some((n) => n.category === "homework_deadline")).toBe(false);
    const existing: ExistingNotification[] = [{ id: "e1", dedupeKey: "x", category: "weekly_report", fireAt: "2026-12-27T16:00:00Z", status: "scheduled" }];
    expect(plan({ preferences: { ...DEFAULT_NOTIFICATION_PREFERENCES, enabled: false }, existing })).toEqual({ toSchedule: [], toCancel: ["e1"], dropped: [] });
  });
});
