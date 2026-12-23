import { describe, expect, it } from "vitest";

import { displayPriority } from "../displayPriority";

const t = (p: Partial<Parameters<typeof displayPriority>[0]>) => ({ status: "todo" as const, due_date: null, manual_priority: null, priority_level: "low" as const, ...p });

describe("display priority", () => {
  const today = "2026-12-21";
  it("manual override wins, even when overdue", () => {
    expect(displayPriority(t({ manual_priority: "low", due_date: "2026-12-01" }), today)).toBe("low");
  });
  it("an active overdue task is always critical regardless of the stored level", () => {
    expect(displayPriority(t({ due_date: "2026-12-20", priority_level: "low" }), today, "medium")).toBe("critical");
    expect(displayPriority(t({ status: "in_progress", due_date: "2026-12-20" }), today)).toBe("critical");
  });
  it("due today is not overdue; live result beats stored", () => {
    expect(displayPriority(t({ due_date: today, priority_level: "low" }), today, "high")).toBe("high");
    expect(displayPriority(t({ due_date: today }), today)).toBe("low");
  });
  it("completed / archived tasks show no priority", () => {
    expect(displayPriority(t({ status: "completed", due_date: "2026-12-01" }), today)).toBeNull();
    expect(displayPriority(t({ status: "archived", manual_priority: "high" }), today)).toBeNull();
  });
});
