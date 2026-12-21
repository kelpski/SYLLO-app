import { describe, expect, it } from "vitest";
import {
  TASK_VIEWS,
  instantRangeToLocalDates,
  isTaskOverdue,
  mergeLockedFields,
  resolveTaskViewFilter,
} from "./views";

// Monday 21 Dec 2026, 23:30 in Riga (21:30 UTC) — late evening, same local day.
const lateMonday = new Date("2026-12-21T21:30:00Z");
// 22:30 UTC = 00:30 Tuesday in Riga, still Monday in UTC.
const afterMidnightRiga = new Date("2026-12-21T22:30:00Z");
const riga = { timeZone: "Europe/Riga" };

describe("resolveTaskViewFilter", () => {
  it("today uses the student's local date", () => {
    expect(resolveTaskViewFilter("today", { ...riga, now: lateMonday })).toMatchObject({
      today: "2026-12-21",
      dueFrom: "2026-12-21",
      dueTo: "2026-12-21",
      statuses: ["todo", "in_progress"],
      requireDueDate: true,
    });
    expect(resolveTaskViewFilter("today", { ...riga, now: afterMidnightRiga }).dueFrom).toBe("2026-12-22");
    expect(resolveTaskViewFilter("today", { timeZone: "UTC", now: afterMidnightRiga }).dueFrom).toBe("2026-12-21");
  });

  it("tomorrow, upcoming and overdue are relative to today", () => {
    const ctx = { ...riga, now: lateMonday };
    expect(resolveTaskViewFilter("tomorrow", ctx)).toMatchObject({ dueFrom: "2026-12-22", dueTo: "2026-12-22" });
    const upcoming = resolveTaskViewFilter("upcoming", ctx);
    expect(upcoming.dueFrom).toBe("2026-12-22");
    expect(upcoming.dueTo).toBeUndefined();
    const overdue = resolveTaskViewFilter("overdue", ctx);
    expect(overdue.dueTo).toBe("2026-12-20");
    expect(overdue.dueFrom).toBeUndefined();
    expect(overdue.statuses).toEqual(["todo", "in_progress"]);
  });

  it("week spans the configured week", () => {
    const thursday = new Date("2026-12-24T10:00:00Z");
    expect(resolveTaskViewFilter("week", { ...riga, now: thursday })).toMatchObject({
      dueFrom: "2026-12-21",
      dueTo: "2026-12-27",
    });
    expect(resolveTaskViewFilter("week", { ...riga, now: thursday, weekStart: 7 })).toMatchObject({
      dueFrom: "2026-12-20",
      dueTo: "2026-12-26",
    });
  });

  it("all includes undated active tasks; completed/archived sort by recency", () => {
    const ctx = { ...riga, now: lateMonday };
    const all = resolveTaskViewFilter("all", ctx);
    expect(all.requireDueDate).toBe(false);
    expect(all.dueFrom).toBeUndefined();
    expect(resolveTaskViewFilter("completed", ctx)).toMatchObject({ statuses: ["completed"], order: "completed_desc" });
    expect(resolveTaskViewFilter("archived", ctx)).toMatchObject({ statuses: ["archived"], order: "archived_desc" });
  });

  it("covers every view", () => {
    for (const view of TASK_VIEWS) {
      expect(resolveTaskViewFilter(view, { ...riga, now: lateMonday }).view).toBe(view);
    }
  });
});

describe("isTaskOverdue", () => {
  it("only active tasks with a past date are overdue", () => {
    expect(isTaskOverdue({ due_date: "2026-12-20", status: "todo" }, "2026-12-21")).toBe(true);
    expect(isTaskOverdue({ due_date: "2026-12-21", status: "todo" }, "2026-12-21")).toBe(false);
    expect(isTaskOverdue({ due_date: "2026-12-20", status: "completed" }, "2026-12-21")).toBe(false);
    expect(isTaskOverdue({ due_date: null, status: "in_progress" }, "2026-12-21")).toBe(false);
  });
});

describe("mergeLockedFields", () => {
  it("locks edited reconcilable fields only", () => {
    expect(mergeLockedFields(["title"], { due_date: "2026-12-23", status: "completed", notes: undefined })).toEqual([
      "due_date",
      "title",
    ]);
    expect(mergeLockedFields(null, { progress_percent: 50 })).toEqual([]);
    expect(mergeLockedFields([], { due_time: null })).toEqual(["due_time"]);
  });
});

describe("instantRangeToLocalDates", () => {
  it("maps a local week to its dates with an exclusive end", () => {
    // Riga week Mon 21 Dec 00:00 (22:00Z on 20 Dec) → Mon 28 Dec 00:00.
    expect(
      instantRangeToLocalDates(new Date("2026-12-20T22:00:00Z"), new Date("2026-12-27T22:00:00Z"), "Europe/Riga"),
    ).toEqual({ fromDate: "2026-12-21", toDate: "2026-12-27" });
    expect(() => instantRangeToLocalDates(new Date(1), new Date(1), "UTC")).toThrow(RangeError);
  });
});
