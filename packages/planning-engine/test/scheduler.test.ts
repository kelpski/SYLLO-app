import { describe, expect, it } from "vitest";
import { createPrng, instantToLocal, intervalsOverlap, randomInt, addDaysLocal } from "@syllo/utils";
import {
  type EngineEvent,
  type EngineStudySession,
  type EngineTask,
  type ScheduleInput,
  chunkSize,
  detectConflicts,
  eventBlocksStudy,
  generateSchedule,
  nightInterval,
  resolvePreferences,
  taskDeadline,
} from "../src";
import { NOW, PREFS, TZ, at, event, fmt, session, task } from "./fixtures";

const run = (over: Partial<ScheduleInput>) =>
  generateSchedule({ now: NOW, tasks: [], events: [], preferences: PREFS, ...over });
const keys = (r: ReturnType<typeof run>, taskId: string) =>
  r.explanations.filter((e) => e.taskId === taskId).map((e) => e.message.key);
const minutesOf = (r: ReturnType<typeof run>, taskId: string) =>
  r.sessions.filter((s) => s.taskId === taskId).reduce((a, s) => a + s.minutes, 0);

describe("chunkSize", () => {
  it("balances chunks within min/max", () => {
    expect(chunkSize(45, 20, 50)).toBe(45);
    expect(chunkSize(110, 20, 50)).toBe(40);
    expect(chunkSize(160, 20, 50)).toBe(40);
    expect(chunkSize(51, 20, 50)).toBe(30);
  });
});

describe("generateSchedule — basics", () => {
  it("empty input → empty plan", () => {
    const r = run({});
    expect(r.sessions).toEqual([]);
    expect(r.unschedulable).toEqual([]);
    expect(r.removedSessionIds).toEqual([]);
  });

  it("homework due tomorrow (date-only) is finished the evening before", () => {
    const r = run({ tasks: [task("hw", { dueDate: "2026-12-22", estimatedMinutes: 45 })] });
    expect(r.sessions).toHaveLength(1);
    const s = r.sessions[0]!;
    expect(fmt(s.start)).toBe("2026-12-21 15:00");
    expect(s.minutes).toBe(45);
    expect(s.isNew).toBe(true);
    expect(s.id).toBe("auto:hw:1");
    expect(keys(r, "hw")).toContain("scheduler.reason.readyBeforeSchoolDay");
  });

  it("splits work into sessions with breaks and respects max session length", () => {
    const r = run({ tasks: [task("essay", { dueDate: "2026-12-28", estimatedMinutes: 150 })] });
    const ss = r.sessions.filter((s) => s.taskId === "essay");
    expect(ss.reduce((a, s) => a + s.minutes, 0)).toBe(150);
    for (const s of ss) expect(s.minutes).toBeLessThanOrEqual(50);
    for (let i = 1; i < ss.length; i++) {
      expect(ss[i]!.start.getTime() - ss[i - 1]!.end.getTime()).toBeGreaterThanOrEqual(10 * 60_000);
    }
    expect(keys(r, "essay")).toContain("scheduler.reason.splitIntoSessions");
  });

  it("never exceeds max daily study minutes", () => {
    const tasks = ["a", "b", "c", "d", "e"].map((id) => task(id, { dueDate: "2026-12-30", estimatedMinutes: 100 }));
    const r = run({ tasks, preferences: { ...PREFS, maxDailyStudyMinutes: 120 } });
    for (const mins of Object.values(r.dailyMinutes)) expect(mins).toBeLessThanOrEqual(120);
    expect(r.unschedulable).toEqual([]);
  });

  it("weekend cap can differ", () => {
    const r = run({
      tasks: [task("a", { dueDate: "2026-12-30", estimatedMinutes: 600 })],
      preferences: { ...PREFS, maxDailyStudyMinutes: 60, maxDailyStudyMinutesWeekend: 30, maxSessionMinutes: 30, breakFrequencyMinutes: 30 },
    });
    expect(r.dailyMinutes["2026-12-26"]).toBe(30);
    expect(r.dailyMinutes["2026-12-22"]).toBe(60);
  });
});

describe("generateSchedule — impossible items", () => {
  it("reports shortfall when there is not enough time before the deadline", () => {
    const r = run({
      tasks: [task("big", { dueDate: "2026-12-22", estimatedMinutes: 400 })],
      events: [event("train", "2026-12-21", "15:00", "20:00")],
    });
    // Only 20:00–21:00 is free tonight: one 50-minute session (max length) fits, a second doesn't
    expect(minutesOf(r, "big")).toBe(50);
    expect(r.unschedulable).toHaveLength(1);
    expect(r.unschedulable[0]).toMatchObject({ taskId: "big", requiredMinutes: 400, scheduledMinutes: 50, shortfallMinutes: 350 });
    expect(r.unschedulable[0]!.reason).toEqual({ key: "scheduler.unschedulable.noTimeBeforeDeadline", params: { shortfallMinutes: 350 } });
  });

  it("reports daily-limit shortfall when windows exist but the cap blocks", () => {
    const r = run({
      tasks: [task("big", { dueDate: "2026-12-22", estimatedMinutes: 150 })],
      preferences: { ...PREFS, maxDailyStudyMinutes: 60, maxSessionMinutes: 30, breakFrequencyMinutes: 30 },
    });
    expect(minutesOf(r, "big")).toBe(60);
    expect(r.unschedulable[0]!.reason.key).toBe("scheduler.unschedulable.dailyLimit");
  });

  it("multiple tasks due simultaneously: earliest-deadline-first, then priority", () => {
    const r = run({
      tasks: [
        task("hard", { dueDate: "2026-12-22", estimatedMinutes: 120, difficulty: 5, type: "assignment" }),
        task("easy", { dueDate: "2026-12-22", estimatedMinutes: 120, difficulty: 1 }),
        task("later", { dueDate: "2026-12-29", estimatedMinutes: 60 }),
      ],
      preferences: { ...PREFS, maxDailyStudyMinutes: 180 },
    });
    // 180 minutes today for 240 needed → the higher-priority one is fully placed
    expect(minutesOf(r, "hard")).toBe(120);
    expect(minutesOf(r, "easy")).toBe(60);
    expect(r.unschedulable.map((u) => u.taskId)).toEqual(["easy"]);
    expect(minutesOf(r, "later")).toBe(60);
  });
});

describe("generateSchedule — fixed sessions & state", () => {
  it("preserves locked and manual sessions and plans around them", () => {
    const locked = session("L1", "a", "2026-12-21", "15:00", "15:40", { locked: true });
    const manual = session("M1", null, "2026-12-21", "16:00", "17:00", { source: "manual" });
    const r = run({ tasks: [task("a", { dueDate: "2026-12-22", estimatedMinutes: 80 })], sessions: [locked, manual] });
    const L = r.sessions.find((s) => s.id === "L1")!;
    expect(L.fixed).toBe(true);
    expect(L.start).toEqual(locked.start);
    expect(L.end).toEqual(locked.end);
    expect(r.sessions.find((s) => s.id === "M1")!.fixed).toBe(true);
    // 40 minutes already locked → 40 more needed
    expect(r.sessions.filter((s) => s.taskId === "a" && !s.fixed).reduce((a, s) => a + s.minutes, 0)).toBe(40);
    expect(keys(r, "a")).toContain("scheduler.reason.alreadyPlanned");
    const conflicts = detectConflicts({ events: [], sessions: r.sessions, preferences: PREFS });
    expect(conflicts.filter((c) => c.severity === "error")).toEqual([]);
  });

  it("reuses ids of flexible sessions and is idempotent", () => {
    const tasks = [task("a", { dueDate: "2026-12-24", estimatedMinutes: 100 })];
    const first = run({ tasks });
    const asInput: EngineStudySession[] = first.sessions.map((s) => ({
      id: s.id,
      taskId: s.taskId,
      start: s.start,
      end: s.end,
      status: "planned",
      locked: false,
      source: "auto",
    }));
    const second = run({ tasks, sessions: asInput });
    expect(second.sessions.map((s) => [s.id, s.start.toISOString(), s.end.toISOString()])).toEqual(
      first.sessions.map((s) => [s.id, s.start.toISOString(), s.end.toISOString()]),
    );
    expect(second.sessions.every((s) => !s.isNew)).toBe(true);
    expect(second.removedSessionIds).toEqual([]);
  });

  it("flexible sessions of finished work are removed", () => {
    const r = run({
      tasks: [task("a", { status: "completed" })],
      sessions: [session("s1", "a", "2026-12-21", "16:00", "16:30")],
    });
    expect(r.sessions).toEqual([]);
    expect(r.removedSessionIds).toEqual(["s1"]);
  });

  it("missed sessions in the past are re-planned (work not lost)", () => {
    const missed = session("m", "a", "2026-12-20", "16:00", "16:45", { status: "missed" });
    const r = run({ tasks: [task("a", { dueDate: "2026-12-23", estimatedMinutes: 45 })], sessions: [missed] });
    expect(minutesOf(r, "a")).toBe(45);
    expect(r.sessions.every((s) => s.start.getTime() >= NOW.getTime())).toBe(true);
  });

  it("partial completion reduces remaining work", () => {
    const r = run({ tasks: [task("a", { dueDate: "2026-12-23", estimatedMinutes: 100, actualMinutes: 60 })] });
    expect(minutesOf(r, "a")).toBe(40);
    const p = run({ tasks: [task("a", { dueDate: "2026-12-23", estimatedMinutes: 100, progressPercent: 90 })] });
    expect(minutesOf(p, "a")).toBe(10);
  });

  it("overdue tasks are scheduled as soon as possible", () => {
    const r = run({ tasks: [task("late", { dueDate: "2026-12-18", estimatedMinutes: 30 }), task("b", { dueDate: "2026-12-28", estimatedMinutes: 30 })] });
    const late = r.sessions.find((s) => s.taskId === "late")!;
    expect(fmt(late.start)).toBe("2026-12-21 15:00");
    expect(keys(r, "late")).toContain("scheduler.reason.overdueAsap");
  });

  it("tasks without deadline go after deadline work and may continue later", () => {
    const r = run({
      tasks: [task("nd", { dueDate: null, estimatedMinutes: 60 }), task("d", { dueDate: "2026-12-22", estimatedMinutes: 45 })],
    });
    const d = r.sessions.find((s) => s.taskId === "d")!;
    const nd = r.sessions.filter((s) => s.taskId === "nd");
    expect(d.start.getTime()).toBeLessThan(nd[0]!.start.getTime());
    const tiny = run({ tasks: [task("nd", { dueDate: null, estimatedMinutes: 600 })], horizonDays: 1 });
    expect(tiny.unschedulable).toEqual([]);
    expect(keys(tiny, "nd")).toContain("scheduler.reason.continuesLater");
  });
});

describe("generateSchedule — assessments, preferences, dependencies", () => {
  it("spreads test preparation over the days before the assessment", () => {
    const r = run({ tasks: [task("test", { type: "test", dueDate: "2026-12-28", estimatedMinutes: 160 })] });
    const days = r.sessions.map((s) => instantToLocal(s.start, TZ).date);
    expect(days).toEqual(["2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27"]);
    expect(r.sessions.every((s) => s.kind === "revision")).toBe(true);
    expect(keys(r, "test")).toContain("scheduler.reason.spreadBeforeAssessment");
  });

  it("assessment with fewer chunks than days ends the day before", () => {
    const r = run({ tasks: [task("test", { type: "test", dueDate: "2026-12-28", estimatedMinutes: 60 })] });
    const days = r.sessions.map((s) => instantToLocal(s.start, TZ).date);
    expect(days).toEqual(["2026-12-25", "2026-12-27"]);
  });

  it("prefers preferred study periods", () => {
    const r = run({ tasks: [task("a", { dueDate: "2026-12-23", estimatedMinutes: 30 })], preferences: { ...PREFS, preferredPeriods: ["evening"] } });
    expect(fmt(r.sessions[0]!.start)).toBe("2026-12-21 17:00");
    expect(r.sessions[0]!.reasons[0]!.key).toBe("scheduler.session.preferredPeriod");
  });

  it("orders a day's sessions hard-first / easy-first", () => {
    const tasks = [
      task("easy", { dueDate: "2026-12-22", estimatedMinutes: 30, difficulty: 1 }),
      task("hard", { dueDate: "2026-12-23", estimatedMinutes: 30, difficulty: 5 }),
    ];
    const hard = run({ tasks, preferences: { ...PREFS, taskOrder: "hard_first" } });
    expect(hard.sessions.map((s) => s.taskId)).toEqual(["hard", "easy"]);
    const easy = run({ tasks, preferences: { ...PREFS, taskOrder: "easy_first" } });
    expect(easy.sessions.map((s) => s.taskId)).toEqual(["easy", "hard"]);
  });

  it("places prerequisites before dependants", () => {
    const r = run({
      tasks: [
        task("b", { dueDate: "2026-12-22", estimatedMinutes: 30, dependsOn: ["a"] }),
        task("a", { dueDate: "2026-12-28", estimatedMinutes: 30 }),
      ],
    });
    const a = r.sessions.find((s) => s.taskId === "a")!;
    const b = r.sessions.find((s) => s.taskId === "b")!;
    expect(a.end.getTime()).toBeLessThanOrEqual(b.start.getTime());
    expect(keys(r, "b")).toContain("scheduler.reason.afterDependency");
  });

  it("keeps wall-clock windows across the March DST change", () => {
    const now = at("2026-03-27", "12:00");
    const r = generateSchedule({
      now,
      tasks: [task("a", { dueDate: "2026-03-31", estimatedMinutes: 600 })],
      events: [],
      preferences: { ...PREFS, maxDailyStudyMinutes: 120 },
    });
    const sunday = r.sessions.filter((s) => instantToLocal(s.start, TZ).date === "2026-03-29");
    expect(sunday.length).toBeGreaterThan(0);
    expect(fmt(sunday[0]!.start)).toBe("2026-03-29 10:00");
    expect(r.dailyMinutes["2026-03-29"]).toBe(120);
  });
});

describe("generateSchedule — determinism & invariants", () => {
  it("is deterministic and independent of input order", () => {
    const tasks: EngineTask[] = [
      task("t1", { dueDate: "2026-12-23", estimatedMinutes: 70 }),
      task("t2", { dueDate: "2026-12-23", estimatedMinutes: 70 }),
      task("t3", { type: "exam", dueDate: "2026-12-30", estimatedMinutes: 200 }),
    ];
    const events = [event("e1", "2026-12-22", "16:00", "17:30"), event("e2", "2026-12-21", "18:00", "19:00")];
    const a = run({ tasks, events });
    const b = run({ tasks: [...tasks].reverse(), events: [...events].reverse() });
    expect(b).toEqual(a);
  });

  it("property: no overlaps, within windows, caps, deadlines, fixed preserved (seeded random)", () => {
    const rand = createPrng(20261221);
    const types = ["homework", "test", "assignment", "reading", "exam", "presentation"] as const;
    for (let round = 0; round < 60; round++) {
      const prefs = { ...PREFS, maxDailyStudyMinutes: randomInt(rand, 60, 240), minBreakMinutes: randomInt(rand, 5, 20) };
      const tasks: EngineTask[] = Array.from({ length: randomInt(rand, 0, 9) }, (_, i) =>
        task(`t${i}`, {
          type: types[randomInt(rand, 0, types.length - 1)]!,
          dueDate: rand() < 0.15 ? null : addDaysLocal("2026-12-21", randomInt(rand, -2, 12)),
          dueTime: rand() < 0.2 ? "10:00" : null,
          estimatedMinutes: randomInt(rand, 10, 300),
          difficulty: randomInt(rand, 1, 5),
          dependsOn: i > 0 && rand() < 0.15 ? [`t${randomInt(rand, 0, i - 1)}`] : [],
        }),
      );
      const events: EngineEvent[] = Array.from({ length: randomInt(rand, 0, 10) }, (_, i) => {
        const date = addDaysLocal("2026-12-21", randomInt(rand, 0, 13));
        const startH = randomInt(rand, 8, 20);
        const len = randomInt(rand, 1, 4) * 30;
        const start = at(date, `${String(startH).padStart(2, "0")}:${rand() < 0.5 ? "00" : "30"}`);
        return { id: `e${i}`, type: "sports_training", start, end: new Date(start.getTime() + len * 60_000) };
      });
      const sessions: EngineStudySession[] = [];
      for (let i = 0; i < randomInt(rand, 0, 3); i++) {
        const date = addDaysLocal("2026-12-21", randomInt(rand, 0, 6));
        const h = randomInt(rand, 15, 19);
        const start = at(date, `${h}:00`);
        const s: EngineStudySession = {
          id: `fx${i}`,
          taskId: tasks.length ? `t${randomInt(rand, 0, tasks.length - 1)}` : null,
          start,
          end: new Date(start.getTime() + 30 * 60_000),
          status: "planned",
          locked: true,
          source: "auto",
        };
        if (!sessions.some((o) => intervalsOverlap(o, s)) && !events.some((e) => intervalsOverlap(e, s))) sessions.push(s);
      }
      const r = generateSchedule({ now: NOW, tasks, events, sessions, preferences: prefs });
      const resolved = resolvePreferences(prefs);
      // fixed preserved exactly
      for (const fx of sessions) {
        const out = r.sessions.find((s) => s.id === fx.id)!;
        expect(out.start).toEqual(fx.start);
        expect(out.end).toEqual(fx.end);
      }
      const fresh = r.sessions.filter((s) => !s.fixed);
      for (let i = 0; i < r.sessions.length; i++) {
        for (let j = i + 1; j < r.sessions.length; j++) {
          const a = r.sessions[i]!;
          const b = r.sessions[j]!;
          expect(intervalsOverlap(a, b)).toBe(false);
          if (!a.fixed || !b.fixed) {
            const gap = Math.max(b.start.getTime() - a.end.getTime(), a.start.getTime() - b.end.getTime());
            expect(gap).toBeGreaterThanOrEqual(prefs.minBreakMinutes * 60_000);
          }
        }
      }
      for (const s of fresh) {
        expect(s.start.getTime()).toBeGreaterThanOrEqual(NOW.getTime());
        expect(s.minutes).toBeLessThanOrEqual(resolved.maxSessionMinutes);
        expect(events.filter(eventBlocksStudy).some((e) => intervalsOverlap(e, s))).toBe(false);
        const date = instantToLocal(s.start, TZ).date;
        for (const night of [nightInterval(addDaysLocal(date, -1), resolved.sleep!, TZ), nightInterval(date, resolved.sleep!, TZ)]) {
          expect(intervalsOverlap(night, s)).toBe(false);
        }
        const t = tasks.find((x) => x.id === s.taskId)!;
        const deadline = taskDeadline(t, TZ);
        if (deadline && deadline.getTime() > NOW.getTime()) expect(s.end.getTime()).toBeLessThanOrEqual(deadline.getTime());
      }
      for (const [date, mins] of Object.entries(r.dailyMinutes)) {
        const fixedMins = r.sessions.filter((s) => s.fixed && instantToLocal(s.start, TZ).date === date).reduce((a, s) => a + s.minutes, 0);
        expect(mins).toBeLessThanOrEqual(Math.max(prefs.maxDailyStudyMinutes, fixedMins));
      }
      // shortfall accounting
      for (const u of r.unschedulable) expect(u.scheduledMinutes + u.shortfallMinutes).toBe(u.requiredMinutes);
    }
  });
});
