import { describe, expect, it } from "vitest";
import { EMPTY_FILTERS, countActiveFilters, filterTasks, groupTasks } from "./filters";

const task = (o: Record<string, unknown>) =>
  ({ title: "T", description: null, notes: null, tags: [], subject_id: null, task_type: "homework", status: "todo", due_date: null, manual_priority: null, priority_level: null, ...o, id: String(o.id) }) as never;

const subjects = [
  { id: "m", name: "Matemātika", color: "#6366F1", sort_order: 1 },
  { id: "b", name: "Bioloģija", color: "#2FB672", sort_order: 0 },
] as never[];

describe("task filters", () => {
  const tasks = [
    task({ id: 1, title: "Vienādojumi", subject_id: "m", priority_level: "high", due_date: "2026-12-22" }),
    task({ id: 2, title: "Šūnas", subject_id: "b", task_type: "test", due_date: "2026-12-24" }),
    task({ id: 3, title: "Lasīt", manual_priority: "low" }),
  ];
  it("filters by text without diacritics, including subject names", () => {
    expect(filterTasks(tasks, { ...EMPTY_FILTERS, query: "vienadojumi" }).map((t: { id: string }) => t.id)).toEqual(["1"]);
    expect(filterTasks(tasks, { ...EMPTY_FILTERS, query: "biologija" }, subjects).map((t: { id: string }) => t.id)).toEqual(["2"]);
  });
  it("filters by subject, priority (manual wins), due and assessments", () => {
    expect(filterTasks(tasks, { ...EMPTY_FILTERS, subjectIds: ["m"] })).toHaveLength(1);
    expect(filterTasks(tasks, { ...EMPTY_FILTERS, priorities: ["low"] }).map((t: { id: string }) => t.id)).toEqual(["3"]);
    expect(filterTasks(tasks, { ...EMPTY_FILTERS, due: "without" })).toHaveLength(1);
    expect(filterTasks(tasks, { ...EMPTY_FILTERS, assessmentsOnly: true }).map((t: { id: string }) => t.id)).toEqual(["2"]);
    expect(countActiveFilters({ ...EMPTY_FILTERS, due: "with", types: ["test"] })).toBe(2);
  });
  it("groups by date, subject and priority in a stable order", () => {
    const byDate = groupTasks([...tasks, task({ id: 4, due_date: "2026-12-20" })], "date", { today: "2026-12-22", subjects });
    expect(byDate.map((g) => g.id)).toEqual(["d:overdue", "d:today", "d:2026-12-24", "d:none"]);
    expect(groupTasks(tasks, "subject", { today: "2026-12-22", subjects }).map((g) => g.id)).toEqual(["s:b", "s:m", "s:none"]);
    expect(groupTasks(tasks, "priority", { today: "2026-12-22", subjects }).map((g) => g.id)).toEqual(["p:high", "p:low", "p:none"]);
  });
});

describe("displayed priority is never stale", () => {
  it("an active task past its due date shows CRITICAL even if the stored level is older", async () => {
    const { effectivePriority } = await import("./filters");
    const stale = task({ id: 9, due_date: "2026-12-22", priority_level: "medium" });
    expect(effectivePriority(stale, "2026-12-23")).toBe("critical");
    expect(effectivePriority(stale, "2026-12-22")).toBe("medium"); // due today: stored level
    expect(effectivePriority(task({ id: 10, due_date: "2026-12-22", priority_level: "medium", status: "completed" }), "2026-12-23")).toBe("medium");
    expect(effectivePriority(task({ id: 11, due_date: "2026-12-22", priority_level: "medium", manual_priority: "low" }), "2026-12-23")).toBe("low");
  });
  it("priority filters and grouping use the derived level", () => {
    const stale = task({ id: 12, due_date: "2026-12-20", priority_level: "medium" });
    expect(filterTasks([stale], { ...EMPTY_FILTERS, priorities: ["critical"] }, [], "2026-12-23")).toHaveLength(1);
    expect(groupTasks([stale], "priority", { today: "2026-12-23", subjects: [] }).map((g) => g.id)).toEqual(["p:critical"]);
  });
});
