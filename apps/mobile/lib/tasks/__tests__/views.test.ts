import { describe, expect, it } from "vitest";

import { task, TZ } from "../../planning/__tests__/fixtures";
import { filterTasks, groupTasks } from "../views";

const now = new Date("2026-12-21T10:00:00Z");
const tasks = [
  task({ id: "a", title: "Eseja", due_date: "2026-12-21", subject_id: "l" }),
  task({ id: "b", title: "Uzdevumi", due_date: "2026-12-22", subject_id: "m" }),
  task({ id: "c", title: "Vecs", due_date: "2026-12-18", subject_id: "m" }),
  task({ id: "d", title: "Pabeigts", status: "completed", completed_at: "2026-12-20T10:00:00Z" }),
];

describe("task views", () => {
  it("matches the server's view bounds", () => {
    expect(filterTasks(tasks, "today", { timeZone: TZ, now }).map((t) => t.id)).toEqual(["a"]);
    expect(filterTasks(tasks, "overdue", { timeZone: TZ, now }).map((t) => t.id)).toEqual(["c"]);
    expect(filterTasks(tasks, "completed", { timeZone: TZ, now }).map((t) => t.id)).toEqual(["d"]);
    expect(filterTasks(tasks, "all", { timeZone: TZ, now, query: "uzdev" }).map((t) => t.id)).toEqual(["b"]);
  });
  it("groups by subject and priority", () => {
    const all = filterTasks(tasks, "bySubject", { timeZone: TZ, now });
    expect(groupTasks(all, "bySubject", new Map()).map((g) => [g.key, g.tasks.length])).toEqual([["m", 2], ["l", 1]]);
  });
});
