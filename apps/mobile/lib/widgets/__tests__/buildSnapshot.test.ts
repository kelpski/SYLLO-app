import { describe, expect, it } from "vitest";

import { prepareSnapshot } from "../../../modules/syllo-widgets/src/snapshot";
import { start, view } from "../../focus/timer";
import { lesson, task, TZ } from "../../planning/__tests__/fixtures";
import { buildCalendarItems, preferencesToEngine } from "../../planning/mappers";
import { buildTodayModel } from "../../planning/today";
import { buildWidgetSnapshot } from "../buildSnapshot";

const labels = { today: "Šodien", nextLesson: "Nākamā stunda", deadlines: "Termiņi", progress: "Progress", recommendation: "Ieteikums", workload: "Slodze", focus: "Fokuss", noLessons: "Vairs nav stundu", nothingDue: "Nekas nav jāizdara", allDone: "Viss izdarīts", signIn: "Pieslēdzies", hidden: "Uzdevums", startFocus: "Sākt", updated: "Atjaunots", tasksLeft: "atlikuši", room: "Telpa", proOnly: "Logrīki ir daļa no Premium plāna.", premium: "Premium plāns" };

describe("widget snapshot builder", () => {
  const now = new Date("2026-12-21T07:00:00Z");
  const tasks = [
    task({ id: "a", title: "Eseja par Raini", due_date: "2026-12-21", subject_id: "lit" }),
    task({ id: "b", title: "Kontroldarbs", task_type: "test", due_date: "2026-12-23", subject_id: "math" }),
  ];
  const items = buildCalendarItems({ fromDate: "2026-12-21", days: 1, timeZone: TZ, now, lessons: [lesson({ id: "l", weekday: 1, start_time: "09:20:00", end_time: "10:00:00", room: "12" })], recurring: [], events: [], overrides: [], sessions: [] });
  const model = buildTodayModel({ now, timeZone: TZ, tasks, subtasksByTask: new Map(), sessions: [], items, preferences: preferencesToEngine(undefined, [], TZ) });
  const subjects = new Map([
    ["math", { id: "math", name: "Matemātika", short_name: "Mat.", color: "#6366F1" } as never],
    ["lit", { id: "lit", name: "Literatūra", short_name: null, color: "#E9579B" } as never],
  ]);
  const base = {
    now,
    locale: "lv" as const,
    model,
    subjects,
    tasks,
    workload: [{ date: "2026-12-21", plannedMinutes: 90, pressure: "normal" } as never],
    hideSensitive: false,
    isPro: true,
    focus: null,
    labels,
    render: (m: { key: string }) => m.key,
    dueLabel: (t: { due_date: string | null }) => t.due_date ?? "",
    weekdayLabel: () => "P",
  };

  it("contains priorities, the next lesson, deadlines with days left, and workload", () => {
    const s = buildWidgetSnapshot(base);
    expect(s.topPriorities[0]).toMatchObject({ id: "a", subject: { name: "Literatūra" }, url: "werloo://tasks/a" });
    expect(s.nextLesson).toMatchObject({ room: "12", subject: { name: "Mat." } });
    expect(s.deadlines.map((d) => [d.id, d.daysLeft, d.kind])).toEqual([["a", 0, "homework"], ["b", 2, "assessment"]]);
    expect(s.weeklyWorkload).toEqual([{ date: "2026-12-21", minutes: 90, level: "moderate", label: "P" }]);
    expect(s.labels.today).toBe("Šodien");
  });

  it("applies the shared priority rule (manual wins, overdue is critical)", () => {
    const over = task({ id: "o", title: "Nokavēts", due_date: "2026-12-18", priority_level: "low" });
    const manual = task({ id: "m", title: "Manuāls", due_date: "2026-12-18", manual_priority: "medium" });
    const m2 = buildTodayModel({ now, timeZone: TZ, tasks: [over, manual], subtasksByTask: new Map(), sessions: [], items, preferences: preferencesToEngine(undefined, [], TZ) });
    const s = buildWidgetSnapshot({ ...base, model: m2, tasks: [over, manual] });
    expect(Object.fromEntries(s.topPriorities.map((p) => [p.id, p.priority]))).toEqual({ o: "critical", m: "medium" });
  });

  it("includes an active focus session with an absolute end time and redacts it when hidden", () => {
    const st = start({ mode: "focus", durationMs: 25 * 60_000 }, now.getTime());
    const s = buildWidgetSnapshot({ ...base, hideSensitive: true, focus: { state: st, view: view(st, now.getTime()), taskTitle: "Eseja" } });
    expect(s.activeFocusSession).toMatchObject({ status: "running", endsAt: "2026-12-21T07:25:00.000Z", taskTitle: "Eseja" });
    const p = prepareSnapshot(s, { hiddenTask: labels.hidden });
    expect(p.activeFocusSession?.taskTitle).toBeNull();
    expect(JSON.stringify(p)).not.toContain("Raini");
  });

  it("gives free students only their next test (for the free Deadlines widget) and nothing else", () => {
    const s = buildWidgetSnapshot({ ...base, isPro: false });
    expect(s.isPro).toBe(false);
    expect(s.freeNextTest).toBe(true);
    expect(s.signedIn).toBe(true);
    expect(s.deadlines.map((d) => [d.id, d.kind])).toEqual([["b", "assessment"]]);
    expect(s.topPriorities).toEqual([]);
    expect(s.nextLesson).toBeNull();
    expect(s.weeklyWorkload).toEqual([]);
    expect(s.recommendation).toBeNull();
    expect(JSON.stringify(s)).not.toContain("Matemātika");
    expect(s.labels.premium).toBe("Premium plāns");
  });

  it("keeps the free next test hidden on the lock screen when hide-sensitive is on", () => {
    const s = buildWidgetSnapshot({ ...base, isPro: false, hideSensitive: true });
    const p = prepareSnapshot(s, { hiddenTask: labels.hidden });
    expect(p.deadlines[0]?.title).toBe(labels.hidden);
  });
});
