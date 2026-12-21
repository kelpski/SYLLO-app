import type {
  FlashcardDeckInsert,
  FlashcardDeckRow,
  FlashcardDeckUpdate,
  FlashcardInsert,
  FlashcardReviewRow,
  FlashcardRow,
  FlashcardUpdate,
  SylloClient,
} from "../client";
import { RepositoryError, assertOk, toRepositoryError, unwrap } from "../errors";

export async function listFlashcardDecks(client: SylloClient, options: { subjectId?: string } = {}): Promise<FlashcardDeckRow[]> {
  let query = client.from("flashcard_decks").select("*").is("deleted_at", null);
  if (options.subjectId) query = query.eq("subject_id", options.subjectId);
  return unwrap(await query.order("updated_at", { ascending: false }), "decks.list");
}

export async function createFlashcardDeck(client: SylloClient, input: FlashcardDeckInsert): Promise<FlashcardDeckRow> {
  return unwrap(await client.from("flashcard_decks").insert(input).select("*").single(), "decks.create");
}

export async function updateFlashcardDeck(client: SylloClient, id: string, patch: FlashcardDeckUpdate): Promise<FlashcardDeckRow> {
  return unwrap(await client.from("flashcard_decks").update(patch).eq("id", id).select("*").single(), "decks.update");
}

export function softDeleteFlashcardDeck(client: SylloClient, id: string): Promise<FlashcardDeckRow> {
  return updateFlashcardDeck(client, id, { deleted_at: new Date().toISOString() });
}

export async function listFlashcards(client: SylloClient, deckId: string): Promise<FlashcardRow[]> {
  return unwrap(
    await client.from("flashcards").select("*").eq("deck_id", deckId).order("sort_order").order("created_at"),
    "cards.list",
  );
}

export async function createFlashcards(client: SylloClient, inputs: FlashcardInsert[]): Promise<FlashcardRow[]> {
  if (inputs.length === 0) return [];
  return unwrap(await client.from("flashcards").insert(inputs).select("*"), "cards.create");
}

export async function updateFlashcard(client: SylloClient, id: string, patch: FlashcardUpdate): Promise<FlashcardRow> {
  return unwrap(await client.from("flashcards").update(patch).eq("id", id).select("*").single(), "cards.update");
}

export async function deleteFlashcard(client: SylloClient, id: string): Promise<void> {
  assertOk(await client.from("flashcards").delete().eq("id", id), "cards.delete");
}

/** Cards due for review at `now` (not suspended, deck not deleted), oldest due first. */
export async function listDueFlashcards(
  client: SylloClient,
  options: { deckId?: string; now?: Date; limit?: number } = {},
): Promise<FlashcardRow[]> {
  let query = client
    .from("flashcards")
    .select("*, flashcard_decks!inner(deleted_at)")
    .is("flashcard_decks.deleted_at", null)
    .eq("is_suspended", false)
    .lte("due_at", (options.now ?? new Date()).toISOString());
  if (options.deckId) query = query.eq("deck_id", options.deckId);
  const rows = unwrap(await query.order("due_at").limit(options.limit ?? 50), "cards.due");
  return rows.map(({ flashcard_decks: _deck, ...card }) => card as FlashcardRow);
}

/** Scheduling state computed by the spaced-repetition engine (packages/planning-engine). */
export interface FlashcardSchedule {
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
  lapses: number;
  dueAt: Date;
}

/**
 * Records one review and applies the next schedule. The card update is guarded
 * by `version`, so two devices reviewing the same card cannot both win.
 */
export async function recordFlashcardReview(
  client: SylloClient,
  card: Pick<FlashcardRow, "id" | "version" | "ease_factor" | "interval_days">,
  review: { rating: number; next: FlashcardSchedule; durationMs?: number; reviewedAt?: Date },
): Promise<{ card: FlashcardRow; review: FlashcardReviewRow }> {
  if (!Number.isInteger(review.rating) || review.rating < 0 || review.rating > 5) {
    throw new RepositoryError("validation", "rating must be an integer 0–5", { operation: "cards.review" });
  }
  const reviewedAt = (review.reviewedAt ?? new Date()).toISOString();
  const updated = await client
    .from("flashcards")
    .update({
      ease_factor: review.next.easeFactor,
      interval_days: review.next.intervalDays,
      repetitions: review.next.repetitions,
      lapses: review.next.lapses,
      due_at: review.next.dueAt.toISOString(),
      last_reviewed_at: reviewedAt,
    })
    .eq("id", card.id)
    .eq("version", card.version)
    .select("*")
    .maybeSingle();
  if (updated.error) throw toRepositoryError(updated.error, "cards.review");
  if (!updated.data) {
    throw new RepositoryError("stale_version", "This card was reviewed on another device.", { operation: "cards.review" });
  }
  const inserted = await client
    .from("flashcard_reviews")
    .insert({
      flashcard_id: card.id,
      rating: review.rating,
      reviewed_at: reviewedAt,
      duration_ms: review.durationMs ?? null,
      previous_interval_days: card.interval_days,
      new_interval_days: review.next.intervalDays,
      previous_ease_factor: card.ease_factor,
      new_ease_factor: review.next.easeFactor,
    })
    .select("*")
    .single();
  return { card: updated.data, review: unwrap(inserted, "cards.review:log") };
}
