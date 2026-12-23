import { describe, expect, it } from "vitest";
import { applyProposalById, undoProposalById } from "../src/planning/service";
import { confirmImport } from "../src/imports/service";
import { planForUser } from "../src/notifications/cron";
import { FakeDb } from "./fake-supabase";

const U = "aaaaaaaa-0000-4000-8000-000000000001";
const now = new Date("2026-12-22T10:00:00Z");

describe("import confirmation", () => {
  const seed = () =>
    new FakeDb({
      import_batches: [{ id: "b1", user_id: U, kind: "text", status: "review", storage_paths: [`${U}/b1/1-a.png`], retain_upload: false, confirmed_at: null, original_deleted_at: null }],
      import_candidates: [
        { id: "c1c1c1c1-0000-4000-8000-000000000001", user_id: U, batch_id: "b1", position: 0, status: "pending", title: "Uzdevumi 4–12", task_type: "homework", due_date: "2026-12-23", due_time: null, subject_id: null, estimated_minutes: null, original_instructions: "Izpildīt 4.–12.", confirmed_task_id: null },
        { id: "c2c2c2c2-0000-4000-8000-000000000002", user_id: U, batch_id: "b1", position: 1, status: "pending", title: "Eseja", task_type: "assignment", due_date: "2026-12-28", due_time: null, subject_id: null, estimated_minutes: 60, original_instructions: null, confirmed_task_id: null },
      ],
      tasks: [{ id: "t-existing", user_id: U, title: "My essay", status: "todo", deleted_at: null, locked_fields: ["title"], due_date: null, estimated_minutes: null, task_type: "assignment", original_instructions: null, tags: [] }],
      "storage:imports": [{ path: `${U}/b1/1-a.png` }],
    });

  it("creates tasks idempotently and merges without overwriting locked fields", async () => {
    const fake = seed();
    const db = fake.client(U);
    const decisions = [
      { id: "c1c1c1c1-0000-4000-8000-000000000001", selected: true },
      { id: "c2c2c2c2-0000-4000-8000-000000000002", selected: true, mergeIntoTaskId: "t-existing" },
    ];
    const first = await confirmImport(db, U, "b1", decisions, now);
    expect(first.created).toHaveLength(1);
    expect(first.merged).toEqual(["t-existing"]);
    const second = await confirmImport(db, U, "b1", decisions, now);
    expect(second.created).toEqual(first.created);
    expect(fake.table("tasks")).toHaveLength(2);
    const created = fake.table("tasks").find((t) => t.id === first.created[0])!;
    expect(created.idempotency_key).toBe("c1c1c1c1-0000-4000-8000-000000000001");
    expect(created.original_instructions).toBe("Izpildīt 4.–12.");
    const merged = fake.table("tasks").find((t) => t.id === "t-existing")!;
    expect(merged.title).toBe("My essay"); // locked by the student
    expect(merged.due_date).toBe("2026-12-28");
    expect(merged.estimated_minutes).toBe(60);
    expect(fake.table("storage:imports")).toHaveLength(0);
    expect(fake.table("import_batches")[0]!.status).toBe("confirmed");
  });

  it("keeps uploads when retain_upload is set", async () => {
    const fake = seed();
    fake.table("import_batches")[0]!.retain_upload = true;
    await confirmImport(fake.client(U), U, "b1", [], now);
    expect(fake.table("storage:imports")).toHaveLength(1);
  });
});

describe("proposal apply / undo", () => {
  const future = (h: number) => new Date(now.getTime() + h * 3_600_000).toISOString();
  const seed = () =>
    new FakeDb({
      study_sessions: [
        { id: "s-flex", user_id: U, status: "planned", is_locked: false, is_flexible: true, starts_at: future(5), ends_at: future(6), deleted_at: null },
        { id: "s-locked", user_id: U, status: "planned", is_locked: true, is_flexible: true, starts_at: future(7), ends_at: future(8), deleted_at: null },
        { id: "s-manual", user_id: U, status: "planned", is_locked: false, is_flexible: false, starts_at: future(9), ends_at: future(10), deleted_at: null },
      ],
      tasks: [{ id: "t1", user_id: U, title: "Fizika", subject_id: null, status: "todo", deleted_at: null }],
      study_plan_versions: [
        {
          id: "p1",
          user_id: U,
          plan_id: "plan",
          accepted_at: null,
          input_snapshot: { trigger: "manual" },
          proposal: {
            moves: [
              { sessionId: "s-flex", taskId: "t1", from: { start: future(5), end: future(6) }, to: { start: future(24), end: future(25) } },
              { sessionId: "s-locked", taskId: "t1", from: { start: future(7), end: future(8) }, to: { start: future(30), end: future(31) } },
            ],
            creates: [{ sessionId: "auto:t1:1", taskId: "t1", start: future(26), end: future(27), kind: "work" }],
            removals: [{ sessionId: "s-manual", taskId: null, start: future(9), end: future(10), kind: "work" }],
            unchanged: [],
            conflicts: [],
            explanation: [],
            impact: { deadlinesAtRisk: [], minutesMoved: 0 },
            unschedulable: [],
            isEmpty: false,
          },
        },
      ],
    });

  it("never touches locked or manual sessions, and undo restores the plan", async () => {
    const fake = seed();
    const db = fake.client(U);
    const res = await applyProposalById(db, U, "p1", null, now);
    expect(res.applied).toMatchObject({ moved: 1, created: 1, removed: 0 });
    expect(res.applied.skipped.map((s) => s.sessionId).sort()).toEqual(["s-locked", "s-manual"]);
    const byId = (id: string) => fake.table("study_sessions").find((s) => s.id === id)!;
    expect(byId("s-flex").starts_at).toBe(future(24));
    expect(byId("s-locked").starts_at).toBe(future(7));
    expect(byId("s-manual").deleted_at).toBeNull();
    await expect(applyProposalById(db, U, "p1", null, now)).rejects.toMatchObject({ code: "conflict" });

    const undo = await undoProposalById(db, U, "p1", now);
    expect(undo.restored).toBe(2);
    expect(byId("s-flex").starts_at).toBe(future(5));
    const created = fake.table("study_sessions").find((s) => s.plan_version_id === "p1" && s.id !== "s-flex")!;
    expect(created.deleted_at).not.toBeNull();
  });

  it("applies only the selected changes", async () => {
    const fake = seed();
    const res = await applyProposalById(fake.client(U), U, "p1", ["auto:t1:1"], now);
    expect(res.applied).toMatchObject({ moved: 0, created: 1 });
  });
});

describe("notification cron planner", () => {
  it("upserts by dedupe key without duplicates across runs", async () => {
    const fake = new FakeDb({
      profiles: [{ user_id: U, timezone: "Europe/Riga", locale: "lv" }],
      user_preferences: [{ user_id: U, quiet_hours_enabled: true, quiet_hours_start: "22:00:00", quiet_hours_end: "07:00:00", latest_finish_time: "21:30:00", free_days: [], weekend_available: true, max_daily_study_minutes: 180, weekend_max_study_minutes: 120, session_length_minutes: 45, break_length_minutes: 10, buffer_minutes: 15, test_prep_lead_days: 5, preferred_study_periods: [], task_order_preference: "mixed", week_start: 1 }],
      tasks: [{ id: "t1", user_id: U, title: "Matemātika 4–12", subject_id: null, task_type: "homework", status: "todo", due_date: "2026-12-23", due_time: null, deleted_at: null, tags: [], progress_percent: 0, created_at: now.toISOString() }],
      subjects: [],
      study_sessions: [],
      calendar_events: [],
      recurring_events: [],
      school_lessons: [],
      availability_rules: [],
      task_subtasks: [],
      notification_preferences: [],
      notifications: [],
    });
    const admin = fake.client(null);
    const render = (m: { key: string }) => m.key;
    const first = await planForUser(admin, U, render, now);
    const count = fake.table("notifications").length;
    expect(first.scheduled).toBeGreaterThan(0);
    expect(count).toBe(first.scheduled);
    await planForUser(admin, U, render, now);
    expect(fake.table("notifications").length).toBe(count);
    const keys = fake.table("notifications").map((n) => n.dedupe_key);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("priority recalculation", () => {
  it("persists CRITICAL for a task whose deadline passed and reports the next time-based change", async () => {
    const { recalculatePriorities } = await import("../src/planning/service");
    const fake = new FakeDb({
      profiles: [{ user_id: U, timezone: "Europe/Riga", locale: "lv" }],
      tasks: [
        { id: "t-over", user_id: U, title: "Vocabulary unit 5", subject_id: null, task_type: "homework", status: "todo", due_date: "2026-12-21", due_time: null, estimated_minutes: 20, deleted_at: null, tags: [], progress_percent: 0, priority_level: "medium", priority_score: 30, priority_explanation: {}, manual_priority: null, created_at: now.toISOString() },
        { id: "t-next", user_id: U, title: "Eseja", subject_id: null, task_type: "assignment", status: "todo", due_date: "2027-01-05", due_time: null, estimated_minutes: 60, deleted_at: null, tags: [], progress_percent: 0, priority_level: null, priority_score: null, priority_explanation: null, manual_priority: null, created_at: now.toISOString() },
      ],
    });
    const res = await recalculatePriorities(fake.client(U), U, now);
    expect(fake.table("tasks").find((t) => t.id === "t-over")!.priority_level).toBe("critical");
    expect(res.nextChangeAt).not.toBeNull();
    expect(Date.parse(res.nextChangeAt!)).toBeGreaterThan(now.getTime());
  });
});
