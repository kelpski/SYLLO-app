import type { FlashcardRow } from "@syllo/database";
import { describe, expect, it } from "vitest";
import { cardStage, cardState, deckProgress, isDue, isStruggling, previewIntervals, retentionRate, scheduleReview } from "./srs";

const TZ = "Europe/Riga";
const NOW = new Date("2026-03-04T10:00:00Z"); // 12:00 in Riga

const card = (over: Partial<FlashcardRow> = {}): FlashcardRow =>
  ({
    id: "c1",
    deck_id: "d1",
    user_id: "u",
    front: "Q",
    back: "A",
    hint: null,
    tags: [],
    ease_factor: 2.5,
    interval_days: 0,
    repetitions: 0,
    lapses: 0,
    due_at: "2026-03-04T08:00:00Z",
    last_reviewed_at: null,
    is_suspended: false,
    sort_order: 0,
    source_chunk_id: null,
    created_at: "2026-03-01T00:00:00Z",
    updated_at: "2026-03-01T00:00:00Z",
    version: 1,
    ...over,
  }) as FlashcardRow;

describe("SM-2 bridge", () => {
  it("treats never-reviewed cards as new and schedules at local midnight", () => {
    expect(cardState(card(), TZ).dueDate).toBeNull();
    const r = scheduleReview(card(), "good", { now: NOW, timeZone: TZ });
    expect(r.rating).toBe(4);
    expect(r.schedule.intervalDays).toBe(1);
    // 2026-03-05 00:00 in Riga (UTC+2) = 2026-03-04T22:00Z
    expect(r.schedule.dueAt.toISOString()).toBe("2026-03-04T22:00:00.000Z");
  });

  it("'again' resets the card to today and counts a lapse", () => {
    const r = scheduleReview(card({ repetitions: 3, interval_days: 10, last_reviewed_at: "2026-02-20T10:00:00Z", due_at: "2026-03-02T22:00:00Z" }), "again", { now: NOW, timeZone: TZ });
    expect(r.schedule).toMatchObject({ intervalDays: 0, repetitions: 0, lapses: 1, easeFactor: 2.3 });
    expect(r.schedule.dueAt.toISOString()).toBe("2026-03-03T22:00:00.000Z");
  });

  it("previews intervals for each rating", () => {
    expect(previewIntervals(card(), NOW, TZ)).toEqual({ again: 0, hard: 1, good: 1, easy: 3 });
    expect(previewIntervals(card({ repetitions: 1, interval_days: 1, last_reviewed_at: "2026-03-03T10:00:00Z" }), NOW, TZ)).toEqual({ again: 0, hard: 2, good: 3, easy: 5 });
  });
});

describe("deck helpers", () => {
  it("classifies stages, due cards and struggling cards", () => {
    expect(cardStage(card())).toBe("new");
    expect(cardStage(card({ repetitions: 1, interval_days: 1, last_reviewed_at: "x" }))).toBe("learning");
    expect(cardStage(card({ repetitions: 3, interval_days: 10, last_reviewed_at: "x" }))).toBe("young");
    expect(cardStage(card({ repetitions: 5, interval_days: 30, last_reviewed_at: "x" }))).toBe("mature");
    expect(isDue(card(), NOW)).toBe(true);
    expect(isDue(card({ is_suspended: true }), NOW)).toBe(false);
    expect(isDue(card({ due_at: "2026-03-10T00:00:00Z" }), NOW)).toBe(false);
    expect(isStruggling(card({ lapses: 2 }))).toBe(true);
    expect(isStruggling(card({ ease_factor: 1.8 }))).toBe(true);
    expect(isStruggling(card({ tags: ["difficult"] }))).toBe(true);
    expect(isStruggling(card())).toBe(false);
  });

  it("summarises deck progress and retention", () => {
    const p = deckProgress([card(), card({ repetitions: 5, interval_days: 30, last_reviewed_at: "x", due_at: "2026-04-01T00:00:00Z" })], NOW);
    expect(p).toEqual({ total: 2, due: 1, new: 1, learning: 0, young: 0, mature: 1, masteredShare: 0.5 });
    expect(retentionRate([{ rating: 0 }, { rating: 3 }, { rating: 4 }, { rating: 5 }])).toBe(0.75);
    expect(retentionRate([])).toBeNull();
  });
});
