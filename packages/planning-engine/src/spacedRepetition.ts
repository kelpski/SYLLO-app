/**
 * Spaced repetition — a transparent SM-2 variant tuned for school revision.
 *
 * Ratings map to SM-2 quality q: again = 0, hard = 3, good = 4, easy = 5.
 *
 * Ease factor (EF), starts at 2.5, bounded to [1.3, 3.0]:
 *   - success:  EF' = EF + (0.1 − (5 − q)(0.08 + (5 − q)·0.02))   → hard −0.14, good ±0, easy +0.10
 *   - again:    EF' = EF − 0.2 (gentler than SM-2's −0.8, as in Anki)
 *
 * Interval (days):
 *   - again: repetitions reset to 0, lapses + 1, interval 0 (the card is due again today)
 *   - 1st successful review: hard 1, good 1, easy 3
 *   - 2nd successful review: hard 2, good 3, easy 5   (SM-2 uses 6; shorter suits school terms)
 *   - later: hard max(I+1, round(I·1.2)); good max(I+1, round(I·EF)); easy max(I+1, round(I·EF·1.3))
 *   - capped at `maxIntervalDays` (default 180) and, when `examDate` is set, so the next review
 *     is no later than the day before the exam.
 *
 * Due dates are local calendar dates in the student's timezone: due = today + interval.
 */
import { type LocalDate, addDaysLocal, diffDaysLocal, todayIn } from "@syllo/utils";

export type ReviewRating = "again" | "hard" | "good" | "easy";

export interface CardState {
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
  lapses: number;
  dueDate: LocalDate | null;
  lastReviewedDate?: LocalDate | null;
}

export interface SrsConfig {
  initialEase: number;
  minEase: number;
  maxEase: number;
  maxIntervalDays: number;
}

export const DEFAULT_SRS_CONFIG: SrsConfig = { initialEase: 2.5, minEase: 1.3, maxEase: 3.0, maxIntervalDays: 180 };

export const RATING_QUALITY: Record<ReviewRating, number> = { again: 0, hard: 3, good: 4, easy: 5 };

export function newCardState(config: Partial<SrsConfig> = {}): CardState {
  return { easeFactor: config.initialEase ?? DEFAULT_SRS_CONFIG.initialEase, intervalDays: 0, repetitions: 0, lapses: 0, dueDate: null, lastReviewedDate: null };
}

export interface ReviewOptions {
  now: Date;
  timezone: string;
  /** Optional exam date: reviews are scheduled no later than the day before. */
  examDate?: LocalDate | string | null;
  config?: Partial<SrsConfig>;
}

export function reviewCard(state: CardState, rating: ReviewRating, options: ReviewOptions): CardState {
  const cfg = { ...DEFAULT_SRS_CONFIG, ...options.config };
  const today = todayIn(options.timezone, options.now);
  const q = RATING_QUALITY[rating];
  const clampEase = (e: number) => Math.round(Math.min(cfg.maxEase, Math.max(cfg.minEase, e)) * 100) / 100;

  if (rating === "again") {
    return {
      easeFactor: clampEase(state.easeFactor - 0.2),
      intervalDays: 0,
      repetitions: 0,
      lapses: state.lapses + 1,
      dueDate: today,
      lastReviewedDate: today,
    };
  }
  const ease = clampEase(state.easeFactor + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)));
  const prev = Math.max(0, state.intervalDays);
  let interval: number;
  if (state.repetitions === 0) interval = { hard: 1, good: 1, easy: 3 }[rating];
  else if (state.repetitions === 1) interval = { hard: 2, good: 3, easy: 5 }[rating];
  else if (rating === "hard") interval = Math.max(prev + 1, Math.round(prev * 1.2));
  else if (rating === "good") interval = Math.max(prev + 1, Math.round(prev * ease));
  else interval = Math.max(prev + 1, Math.round(prev * ease * 1.3));
  interval = Math.min(cfg.maxIntervalDays, interval);
  if (options.examDate) {
    const untilExam = diffDaysLocal(options.examDate, today) - 1;
    if (untilExam >= 1) interval = Math.min(interval, untilExam);
  }
  return {
    easeFactor: ease,
    intervalDays: interval,
    repetitions: state.repetitions + 1,
    lapses: state.lapses,
    dueDate: addDaysLocal(today, interval),
    lastReviewedDate: today,
  };
}

/** New cards (never reviewed) are due immediately. */
export function isCardDue(state: CardState, now: Date, timezone: string): boolean {
  return state.dueDate === null || state.dueDate <= todayIn(timezone, now);
}

/** Due cards first by due date (overdue first), new cards last, ties by id. */
export function sortDueCards<T extends { id: string; state: CardState }>(cards: readonly T[], now: Date, timezone: string): T[] {
  return cards
    .filter((c) => isCardDue(c.state, now, timezone))
    .sort((a, b) => {
      const ad = a.state.dueDate ?? "9999-12-31";
      const bd = b.state.dueDate ?? "9999-12-31";
      return ad < bd ? -1 : ad > bd ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });
}
