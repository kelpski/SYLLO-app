import { describe, expect, it } from "vitest";
import { asLocalDate } from "@syllo/utils";
import { type CardState, isCardDue, newCardState, reviewCard, sortDueCards } from "../src";
import { NOW, TZ } from "./fixtures";

const o = { now: NOW, timezone: TZ };

describe("spaced repetition (SM-2 variant)", () => {
  it("new card progression with good ratings", () => {
    let c = newCardState();
    expect(isCardDue(c, NOW, TZ)).toBe(true);
    c = reviewCard(c, "good", o);
    expect(c).toMatchObject({ intervalDays: 1, repetitions: 1, dueDate: "2026-12-22", easeFactor: 2.5 });
    c = reviewCard(c, "good", o);
    expect(c).toMatchObject({ intervalDays: 3, repetitions: 2 });
    c = reviewCard(c, "good", o);
    expect(c.intervalDays).toBe(8); // round(3 × 2.5)
    expect(isCardDue(c, NOW, TZ)).toBe(false);
  });

  it("ease changes per rating and stays within bounds", () => {
    const c = newCardState();
    expect(reviewCard(c, "easy", o)).toMatchObject({ easeFactor: 2.6, intervalDays: 3 });
    expect(reviewCard(c, "hard", o).easeFactor).toBe(2.36);
    let low = { ...c, easeFactor: 1.35 };
    low = reviewCard(low, "again", o);
    expect(low.easeFactor).toBe(1.3);
    expect(reviewCard({ ...c, easeFactor: 2.98 }, "easy", o).easeFactor).toBe(3);
  });

  it("again resets repetitions, counts a lapse and is due today", () => {
    const c = reviewCard({ easeFactor: 2.5, intervalDays: 20, repetitions: 5, lapses: 1, dueDate: asLocalDate("2026-12-21") }, "again", o);
    expect(c).toMatchObject({ repetitions: 0, lapses: 2, intervalDays: 0, dueDate: "2026-12-21", easeFactor: 2.3 });
  });

  it("caps intervals before an exam and at the max", () => {
    const mature: CardState = { easeFactor: 2.5, intervalDays: 30, repetitions: 4, lapses: 0, dueDate: asLocalDate("2026-12-21") };
    expect(reviewCard(mature, "good", { ...o, examDate: "2026-12-28" })).toMatchObject({ intervalDays: 6, dueDate: "2026-12-27" });
    expect(reviewCard({ ...mature, intervalDays: 170 }, "easy", o).intervalDays).toBe(180);
  });

  it("due date uses the user's local date", () => {
    // 23:30 UTC = 01:30 next day in Riga
    const late = new Date("2026-12-21T23:30:00Z");
    expect(reviewCard(newCardState(), "good", { now: late, timezone: TZ }).dueDate).toBe("2026-12-23");
  });

  it("sorts due cards (overdue first, new last)", () => {
    const cards = [
      { id: "new", state: newCardState() },
      { id: "b", state: { ...newCardState(), dueDate: asLocalDate("2026-12-20") } },
      { id: "a", state: { ...newCardState(), dueDate: asLocalDate("2026-12-18") } },
      { id: "future", state: { ...newCardState(), dueDate: asLocalDate("2026-12-30") } },
    ];
    expect(sortDueCards(cards, NOW, TZ).map((c) => c.id)).toEqual(["a", "b", "new"]);
  });
});
