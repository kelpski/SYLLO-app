/**
 * Bridges `flashcards` rows and the SM-2 engine in @syllo/planning-engine. Due dates are local
 * calendar days in the student's timezone; a card is stored as due at local midnight.
 */
import type { FlashcardRow } from "@syllo/database";
import { RATING_QUALITY, reviewCard, type CardState, type ReviewRating } from "@syllo/planning-engine";
import { startOfLocalDayInstant, todayIn, type LocalDate } from "@syllo/utils";
import { localIsoDate } from "../time";

export const DIFFICULT_TAG = "difficult";
export const AI_TAG = "ai-generated";

export function cardState(card: Pick<FlashcardRow, "ease_factor" | "interval_days" | "repetitions" | "lapses" | "due_at" | "last_reviewed_at">, timeZone: string): CardState {
  const isNew = card.last_reviewed_at === null && card.repetitions === 0;
  return {
    easeFactor: Number(card.ease_factor),
    intervalDays: card.interval_days,
    repetitions: card.repetitions,
    lapses: card.lapses,
    dueDate: isNew ? null : (localIsoDate(new Date(card.due_at), timeZone) as LocalDate),
    lastReviewedDate: card.last_reviewed_at ? (localIsoDate(new Date(card.last_reviewed_at), timeZone) as LocalDate) : null,
  };
}

export function scheduleReview(
  card: Parameters<typeof cardState>[0],
  rating: ReviewRating,
  options: { now: Date; timeZone: string; examDate?: string | null },
) {
  const next = reviewCard(cardState(card, options.timeZone), rating, { now: options.now, timezone: options.timeZone, examDate: options.examDate ?? null });
  const dueDate = next.dueDate ?? todayIn(options.timeZone, options.now);
  return {
    rating: RATING_QUALITY[rating],
    state: next,
    schedule: {
      easeFactor: next.easeFactor,
      intervalDays: next.intervalDays,
      repetitions: next.repetitions,
      lapses: next.lapses,
      dueAt: startOfLocalDayInstant(dueDate, options.timeZone),
    },
  };
}

/** Preview of the next interval for each rating (shown on the rating buttons). */
export function previewIntervals(card: Parameters<typeof cardState>[0], now: Date, timeZone: string): Record<ReviewRating, number> {
  const state = cardState(card, timeZone);
  const out = {} as Record<ReviewRating, number>;
  for (const r of ["again", "hard", "good", "easy"] as const) out[r] = reviewCard(state, r, { now, timezone: timeZone }).intervalDays;
  return out;
}

export type CardStage = "new" | "learning" | "young" | "mature";

/** new: never reviewed · learning: interval < 3 d · young: < 21 d · mature: ≥ 21 d. */
export function cardStage(card: Pick<FlashcardRow, "repetitions" | "interval_days" | "last_reviewed_at">): CardStage {
  if (card.last_reviewed_at === null && card.repetitions === 0) return "new";
  if (card.interval_days < 3) return "learning";
  if (card.interval_days < 21) return "young";
  return "mature";
}

export function isDue(card: Pick<FlashcardRow, "due_at" | "is_suspended">, now: Date): boolean {
  return !card.is_suspended && new Date(card.due_at).getTime() <= now.getTime();
}

/** Struggling: lapsed at least twice or ease dropped below 2.0, or marked difficult. */
export function isStruggling(card: Pick<FlashcardRow, "lapses" | "ease_factor" | "tags">): boolean {
  return card.tags.includes(DIFFICULT_TAG) || card.lapses >= 2 || Number(card.ease_factor) < 2.0;
}

export function deckProgress(cards: readonly Pick<FlashcardRow, "repetitions" | "interval_days" | "last_reviewed_at" | "due_at" | "is_suspended">[], now: Date) {
  const counts: Record<CardStage, number> = { new: 0, learning: 0, young: 0, mature: 0 };
  let due = 0;
  for (const c of cards) {
    counts[cardStage(c)]++;
    if (isDue(c, now)) due++;
  }
  const total = cards.length;
  return { total, due, ...counts, masteredShare: total ? counts.mature / total : 0 };
}

/** Retention over reviews: share of reviews rated hard/good/easy (quality ≥ 3). */
export function retentionRate(reviews: readonly { rating: number }[]): number | null {
  if (reviews.length === 0) return null;
  return reviews.filter((r) => r.rating >= 3).length / reviews.length;
}
