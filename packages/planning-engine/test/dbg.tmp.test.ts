import { it } from "vitest";
import { generateSchedule } from "../src";
import { NOW, PREFS, event, task } from "./fixtures";
it("dbg", () => {
  const which = process.env.WHICH;
  const all = {
    hw1: task("hw1", { estimatedMinutes: 45, dueDate: "2026-12-22" }),
    test1: task("test1", { type: "test", subjectId: "bio", estimatedMinutes: 160, dueDate: "2026-12-28", difficulty: 4 }),
    read: task("read", { type: "reading", dueDate: null, estimatedMinutes: 30 }),
    essay: task("essay", { type: "assignment", subjectId: "lit", estimatedMinutes: 120, dueDate: "2026-12-24" }),
  } as const;
  const r = generateSchedule({ now: NOW, preferences: PREFS, tasks: [all[which as keyof typeof all]], events: process.env.EV ? [event("train", "2026-12-21", "17:00", "18:30")] : [] });
  process.stderr.write(JSON.stringify(r.sessions.map((s) => [s.start, s.minutes])) + "\n");
});
