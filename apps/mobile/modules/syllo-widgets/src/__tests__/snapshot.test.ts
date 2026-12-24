import { describe, expect, it } from "vitest";

import { emptySnapshot, parseSnapshot, prepareSnapshot, serializeSnapshot, type WidgetSnapshot } from "../snapshot";

const math = { name: "Matemātika", color: "#635BFF" };
const base: WidgetSnapshot = {
  ...emptySnapshot("lv", new Date("2026-12-21T07:00:00Z"), "2026-12-21"),
  signedIn: true,
  topPriorities: Array.from({ length: 8 }, (_, i) => ({
    id: `t${i}`,
    title: `Uzdevums ${i} `.repeat(i === 0 ? 20 : 1).trim(),
    subject: math,
    priority: "high" as const,
    dueDate: "2026-12-22",
    dueTime: null,
    isAssessment: false,
    dueLabel: "rīt",
    url: `zerrlo://tasks/t${i}`,
  })),
  nextLesson: { subject: math, startsAt: "2026-12-21T08:00:00Z", endsAt: "2026-12-21T08:40:00Z", room: "204", url: "zerrlo://calendar" },
  recommendation: { text: "Sāc ar matemātiku — kontroldarbs ceturtdien.", url: null },
  activeFocusSession: {
    mode: "pomodoro",
    phase: "focus",
    status: "running",
    taskTitle: "Algebra",
    endsAt: "2026-12-21T08:25:00Z",
    runningSince: "2026-12-21T08:00:00Z",
    elapsedMs: 0,
  },
};

describe("widget snapshot", () => {
  it("caps list sizes and truncates long titles", () => {
    const p = prepareSnapshot(base, { hiddenTask: "Uzdevums" });
    expect(p.topPriorities).toHaveLength(5);
    expect(p.topPriorities[0]!.title.length).toBeLessThanOrEqual(80);
    expect(p.topPriorities[0]!.title.endsWith("…")).toBe(true);
  });

  it("redacts names, rooms, recommendation and focus task when hideSensitive is on", () => {
    const p = prepareSnapshot({ ...base, hideSensitive: true }, { hiddenTask: "Task" });
    expect(p.topPriorities.every((t) => t.title === "Task" && t.subject?.name === "•••")).toBe(true);
    expect(p.nextLesson).toMatchObject({ room: null, subject: { name: "•••" }, startsAt: "2026-12-21T08:00:00Z" });
    expect(p.recommendation).toBeNull();
    expect(p.activeFocusSession?.taskTitle).toBeNull();
    expect(JSON.stringify(p)).not.toContain("Matemātika");
  });

  it("round-trips and rejects unknown versions", () => {
    expect(parseSnapshot(serializeSnapshot(base))).toEqual(base);
    expect(parseSnapshot(JSON.stringify({ ...base, version: 2 }))).toBeNull();
    expect(parseSnapshot("not json")).toBeNull();
  });

  it("stays well under the widget size budget", () => {
    expect(serializeSnapshot(prepareSnapshot(base, { hiddenTask: "x" })).length).toBeLessThan(16_000);
  });

  it("signed-out snapshot contains no student data", () => {
    const e = emptySnapshot("en", new Date(), "2026-12-21");
    expect(e).toMatchObject({ signedIn: false, topPriorities: [], deadlines: [], nextLesson: null });
  });
});
