"use client";

import {
  createFlashcardDeck,
  createFlashcards,
  deleteFlashcard,
  recordFlashcardReview,
  softDeleteFlashcardDeck,
  updateFlashcard,
  updateFlashcardDeck,
  type FlashcardDeckRow,
  type FlashcardRow,
} from "@syllo/database";
import type { ReviewRating } from "@syllo/planning-engine";
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Field,
  IconButton,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
  ProgressBar,
  Textarea,
  cn,
  useToast,
} from "@syllo/ui";
import { Info, Layers, Pencil, Plus, RotateCcw, Sparkles, Star, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { useRegion } from "@/components/app-session";
import { errorKey, useInvalidate, useSubjects } from "@/lib/data/queries";
import { useSupabase } from "@/lib/data/supabase-browser";
import { useFormat } from "@/lib/format";
import { STUDY_ROOT, useAllCards, useCards, useDeckReviews, useDecks } from "@/lib/study/queries";
import { AI_TAG, DIFFICULT_TAG, cardStage, deckProgress, isDue, isStruggling, previewIntervals, retentionRate, scheduleReview } from "@/lib/study/srs";
import { useST } from "@/lib/study/use-st";
import { useNow } from "@/lib/use-now";
import { AiLabel, LoadingCards, QueryError, StatTile, SubjectLabel, SubjectSelect } from "./common";
import { FlashcardGenerator } from "./flashcard-generator";

export function FlashcardsView({ deckId, onSelectDeck }: { deckId: string | null; onSelectDeck: (id: string | null) => void }) {
  const st = useST();
  const db = useSupabase();
  const now = useNow();
  const invalidate = useInvalidate();
  const { toast } = useToast();
  const decks = useDecks();
  const allCards = useAllCards();
  const subjects = useSubjects(true);
  const [deckDialog, setDeckDialog] = useState<{ deck: FlashcardDeckRow | null } | null>(null);

  const subjectById = useMemo(() => new Map((subjects.data ?? []).map((s) => [s.id, s])), [subjects.data]);
  const statsByDeck = useMemo(() => {
    const m = new Map<string, { total: number; due: number }>();
    for (const c of allCards.data ?? []) {
      const s = m.get(c.deck_id) ?? { total: 0, due: 0 };
      s.total++;
      if (isDue(c, now)) s.due++;
      m.set(c.deck_id, s);
    }
    return m;
  }, [allCards.data, now]);

  const deck = (decks.data ?? []).find((d) => d.id === deckId) ?? null;

  if (decks.isPending) return <LoadingCards />;
  if (decks.isError) return <QueryError onRetry={() => decks.refetch()} />;

  return (
    <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
      <aside className="space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="text-small font-semibold">{st("flashcards.decks")}</h2>
          <Button size="sm" variant="ghost" leadingIcon={<Plus />} onClick={() => setDeckDialog({ deck: null })}>
            {st("flashcards.newDeck")}
          </Button>
        </div>
        {(decks.data ?? []).length === 0 ? <p className="text-small text-foreground-muted">{st("flashcards.noDecks")}</p> : null}
        <ul className="space-y-1">
          {(decks.data ?? []).map((d) => {
            const s = statsByDeck.get(d.id) ?? { total: 0, due: 0 };
            return (
              <li key={d.id}>
                <button
                  type="button"
                  onClick={() => onSelectDeck(d.id)}
                  className={cn("flex w-full items-center gap-2 rounded-control px-3 py-2 text-left hover:bg-hover", d.id === deckId && "bg-primary-soft")}
                  aria-current={d.id === deckId ? "true" : undefined}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-small font-medium">{d.title}</span>
                    <SubjectLabel subject={d.subject_id ? subjectById.get(d.subject_id) : null} className="text-caption text-foreground-muted" />
                  </span>
                  {s.due ? <Badge variant="primary">{s.due}</Badge> : <span className="text-caption text-foreground-muted">{s.total}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      </aside>
      <section className="min-w-0">
        {deck ? (
          <DeckDetail key={deck.id} deck={deck} onEdit={() => setDeckDialog({ deck })} onDeleted={() => onSelectDeck(null)} subjectName={deck.subject_id ? subjectById.get(deck.subject_id)?.name : undefined} />
        ) : (
          <Card>
            <EmptyState
              icon={<Layers />}
              title={(decks.data ?? []).length ? st("flashcards.pickDeck") : st("flashcards.emptyTitle")}
              description={st("flashcards.emptyBody")}
              actions={
                <Button leadingIcon={<Plus />} onClick={() => setDeckDialog({ deck: null })}>
                  {st("flashcards.newDeck")}
                </Button>
              }
            />
          </Card>
        )}
      </section>
      {deckDialog ? (
        <DeckDialog
          deck={deckDialog.deck}
          subjects={subjects.data ?? []}
          onClose={() => setDeckDialog(null)}
          onSave={async (title, subjectId) => {
            try {
              if (deckDialog.deck) await updateFlashcardDeck(db, deckDialog.deck.id, { title, subject_id: subjectId });
              else {
                const created = await createFlashcardDeck(db, { title, subject_id: subjectId, origin: "manual" });
                onSelectDeck(created.id);
              }
              await invalidate(STUDY_ROOT);
              setDeckDialog(null);
            } catch (e) {
              toast({ title: st(errorKey(e)), variant: "error" });
            }
          }}
        />
      ) : null}
    </div>
  );
}

function DeckDialog({ deck, subjects, onClose, onSave }: { deck: FlashcardDeckRow | null; subjects: Parameters<typeof SubjectSelect>[0]["subjects"]; onClose: () => void; onSave: (title: string, subjectId: string | null) => Promise<void> }) {
  const st = useST();
  const [title, setTitle] = useState(deck?.title ?? "");
  const [subjectId, setSubjectId] = useState<string | null>(deck?.subject_id ?? null);
  const [saving, setSaving] = useState(false);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="sm" closeLabel={st("common.actions.close")}>
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!title.trim()) return;
            setSaving(true);
            await onSave(title.trim().slice(0, 200), subjectId);
            setSaving(false);
          }}
        >
          <DialogHeader>
            <DialogTitle>{deck ? st("flashcards.editDeck") : st("flashcards.newDeck")}</DialogTitle>
          </DialogHeader>
          <Field label={st("flashcards.deckTitle")}>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} autoFocus maxLength={200} />
          </Field>
          <Field label={st("common2.subject")}>{(p) => <SubjectSelect id={p.id} subjects={subjects} value={subjectId} onChange={setSubjectId} />}</Field>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              {st("common.actions.cancel")}
            </Button>
            <Button type="submit" loading={saving} disabled={!title.trim()}>
              {st("common.actions.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function AlgorithmInfo() {
  const st = useST();
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button size="sm" variant="ghost" leadingIcon={<Info />}>
          {st("flashcards.howItWorks")}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-96 space-y-2 text-small">
        <h3 className="font-semibold">{st("flashcards.algorithm.title")}</h3>
        <p>{st("flashcards.algorithm.intro")}</p>
        <ul className="list-disc space-y-1 pl-5 text-foreground-secondary">
          <li>{st("flashcards.algorithm.again")}</li>
          <li>{st("flashcards.algorithm.hard")}</li>
          <li>{st("flashcards.algorithm.good")}</li>
          <li>{st("flashcards.algorithm.easy")}</li>
        </ul>
        <p className="text-foreground-secondary">{st("flashcards.algorithm.ease")}</p>
        <p className="text-caption text-foreground-muted">{st("flashcards.algorithm.privacy")}</p>
      </PopoverContent>
    </Popover>
  );
}

function DeckDetail({ deck, onEdit, onDeleted, subjectName }: { deck: FlashcardDeckRow; onEdit: () => void; onDeleted: () => void; subjectName: string | undefined }) {
  const st = useST();
  const db = useSupabase();
  const fmt = useFormat();
  const now = useNow();
  const invalidate = useInvalidate();
  const { toast } = useToast();
  const cards = useCards(deck.id);
  const list = useMemo(() => cards.data ?? [], [cards.data]);
  const reviews = useDeckReviews(deck.id, list.map((c) => c.id));
  const [editing, setEditing] = useState<FlashcardRow | "new" | null>(null);
  const [removing, setRemoving] = useState<FlashcardRow | "deck" | null>(null);
  const [session, setSession] = useState<FlashcardRow[] | null>(null);
  const [generating, setGenerating] = useState(false);

  const progress = deckProgress(list, now);
  const due = list.filter((c) => isDue(c, now)).sort((a, b) => (a.due_at < b.due_at ? -1 : 1));
  const struggling = list.filter(isStruggling);
  const retention = retentionRate(reviews.data ?? []);
  const cardById = new Map(list.map((c) => [c.id, c]));

  const refresh = () => invalidate(STUDY_ROOT);

  if (session) {
    return (
      <ReviewSession
        cards={session}
        onExit={async () => {
          setSession(null);
          await refresh();
        }}
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="min-w-0 flex-1 truncate text-h3 font-semibold">{deck.title}</h2>
        {deck.origin === "ai" ? <AiLabel /> : null}
        <AlgorithmInfo />
        <IconButton label={st("flashcards.editDeck")} onClick={onEdit}>
          <Pencil />
        </IconButton>
        <IconButton label={st("flashcards.deleteDeck")} onClick={() => setRemoving("deck")}>
          <Trash2 />
        </IconButton>
      </div>

      <div className="grid gap-3 sm:grid-cols-4">
        <StatTile label={st("flashcards.stats.due")} value={progress.due} />
        <StatTile label={st("flashcards.stats.total")} value={progress.total} hint={st("flashcards.stats.breakdown", { new: progress.new, learning: progress.learning + progress.young })} />
        <StatTile label={st("flashcards.stats.mastered")} value={progress.mature} hint={st("flashcards.stats.masteredHint")} />
        <StatTile label={st("flashcards.stats.retention")} value={retention === null ? "—" : `${Math.round(retention * 100)}%`} hint={retention === null ? st("flashcards.stats.noReviews") : st("flashcards.stats.reviews", { count: reviews.data?.length ?? 0 })} />
      </div>
      {progress.total ? <ProgressBar value={progress.masteredShare * 100} label={st("flashcards.stats.mastered")} tone="success" /> : null}

      <div className="flex flex-wrap gap-2">
        <Button disabled={!due.length} onClick={() => setSession(due)}>
          {st("flashcards.reviewDue", { count: due.length })}
        </Button>
        <Button variant="outline" leadingIcon={<Star />} disabled={!struggling.length} onClick={() => setSession(struggling)}>
          {st("flashcards.reviewDifficult", { count: struggling.length })}
        </Button>
        <Button variant="outline" leadingIcon={<Plus />} onClick={() => setEditing("new")}>
          {st("flashcards.addCard")}
        </Button>
        <Button variant="ai" leadingIcon={<Sparkles />} onClick={() => setGenerating((v) => !v)} aria-expanded={generating}>
          {st("flashcards.generateAi")}
        </Button>
      </div>

      {generating ? (
        <Card className="p-4">
          <FlashcardGenerator source={{}} defaultSubjectId={deck.subject_id} defaultDeckId={deck.id} defaultDeckTitle={subjectName} onSaved={() => setGenerating(false)} />
        </Card>
      ) : null}

      {cards.isPending ? (
        <LoadingCards count={2} />
      ) : list.length === 0 ? (
        <Card>
          <EmptyState size="sm" icon={<Layers />} title={st("flashcards.noCards")} description={st("flashcards.noCardsBody")} />
        </Card>
      ) : (
        <ul className="divide-y divide-border rounded-card border border-border bg-card">
          {list.map((c) => {
            const stage = cardStage(c);
            const difficult = c.tags.includes(DIFFICULT_TAG);
            return (
              <li key={c.id} className="flex items-start gap-3 p-3">
                <div className="min-w-0 flex-1">
                  <p className="text-small font-medium">{c.front}</p>
                  <p className="text-small text-foreground-secondary">{c.back}</p>
                  <div className="mt-1 flex flex-wrap gap-1.5 text-caption">
                    <Badge variant={stage === "mature" ? "success" : stage === "new" ? "outline" : "neutral"}>{st(`flashcards.stage.${stage}`)}</Badge>
                    {stage !== "new" ? <span className="text-foreground-muted">{isDue(c, now) ? st("flashcards.dueNow") : st("flashcards.dueOn", { date: fmt.date(c.due_at, "short") })}</span> : null}
                    {c.tags.includes(AI_TAG) ? <AiLabel /> : null}
                    {isStruggling(c) && !difficult ? <Badge variant="warning">{st("flashcards.struggling")}</Badge> : null}
                  </div>
                </div>
                <IconButton
                  size="sm"
                  label={difficult ? st("flashcards.unmarkDifficult") : st("flashcards.markDifficult")}
                  aria-pressed={difficult}
                  onClick={async () => {
                    await updateFlashcard(db, c.id, { tags: difficult ? c.tags.filter((t) => t !== DIFFICULT_TAG) : [...c.tags, DIFFICULT_TAG] });
                    await refresh();
                  }}
                >
                  <Star className={cn(difficult && "fill-warning text-warning")} />
                </IconButton>
                <IconButton size="sm" label={st("common.actions.edit")} onClick={() => setEditing(c)}>
                  <Pencil />
                </IconButton>
                <IconButton size="sm" label={st("common.actions.delete")} onClick={() => setRemoving(c)}>
                  <Trash2 />
                </IconButton>
              </li>
            );
          })}
        </ul>
      )}

      {(reviews.data ?? []).length ? (
        <section>
          <h3 className="mb-2 text-small font-semibold">{st("flashcards.history")}</h3>
          <ul className="space-y-1 text-small">
            {(reviews.data ?? []).slice(0, 15).map((r) => (
              <li key={r.id} className="flex items-center gap-3">
                <span className="w-28 shrink-0 text-caption text-foreground-muted">{fmt.date(r.reviewed_at, "short")} {fmt.time(r.reviewed_at)}</span>
                <span className="min-w-0 flex-1 truncate">{cardById.get(r.flashcard_id)?.front ?? "—"}</span>
                <Badge variant={r.rating >= 4 ? "success" : r.rating === 3 ? "warning" : "urgent"}>{st(`study.flashcards.rate.${ratingName(r.rating)}`)}</Badge>
                <span className="w-20 text-right text-caption text-foreground-muted">{st("flashcards.intervalDays", { count: r.new_interval_days ?? 0 })}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {editing ? (
        <CardDialog
          card={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSave={async (front, back, hint) => {
            try {
              if (editing === "new") await createFlashcards(db, [{ deck_id: deck.id, front, back, hint, sort_order: list.length }]);
              else await updateFlashcard(db, editing.id, { front, back, hint });
              await refresh();
              setEditing(null);
            } catch (e) {
              toast({ title: st(errorKey(e)), variant: "error" });
            }
          }}
        />
      ) : null}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        destructive
        title={removing === "deck" ? st("flashcards.deleteDeckTitle") : st("flashcards.deleteCardTitle")}
        description={removing === "deck" ? st("flashcards.deleteDeckBody") : undefined}
        confirmLabel={st("common.actions.delete")}
        cancelLabel={st("common.actions.cancel")}
        onConfirm={async () => {
          if (removing === "deck") {
            await softDeleteFlashcardDeck(db, deck.id);
            onDeleted();
          } else if (removing) await deleteFlashcard(db, removing.id);
          await refresh();
          setRemoving(null);
        }}
      />
    </div>
  );
}

/** Wall-clock reader for event handlers (kept outside render). */
const wallClock = () => Date.now();

export const ratingName = (q: number): ReviewRating => (q >= 5 ? "easy" : q === 4 ? "good" : q === 3 ? "hard" : "again");

function CardDialog({ card, onClose, onSave }: { card: FlashcardRow | null; onClose: () => void; onSave: (front: string, back: string, hint: string | null) => Promise<void> }) {
  const st = useST();
  const [front, setFront] = useState(card?.front ?? "");
  const [back, setBack] = useState(card?.back ?? "");
  const [hint, setHint] = useState(card?.hint ?? "");
  const [saving, setSaving] = useState(false);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent closeLabel={st("common.actions.close")}>
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!front.trim() || !back.trim()) return;
            setSaving(true);
            await onSave(front.trim().slice(0, 2000), back.trim().slice(0, 4000), hint.trim() || null);
            setSaving(false);
          }}
        >
          <DialogHeader>
            <DialogTitle>{card ? st("flashcards.editCard") : st("flashcards.addCard")}</DialogTitle>
          </DialogHeader>
          <Field label={st("flashcards.front")}>
            <Textarea rows={2} value={front} onChange={(e) => setFront(e.target.value)} autoFocus />
          </Field>
          <Field label={st("flashcards.back")}>
            <Textarea rows={3} value={back} onChange={(e) => setBack(e.target.value)} />
          </Field>
          <Field label={st("flashcards.hint")}>
            <Input value={hint} onChange={(e) => setHint(e.target.value)} />
          </Field>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              {st("common.actions.cancel")}
            </Button>
            <Button type="submit" loading={saving} disabled={!front.trim() || !back.trim()}>
              {st("common.actions.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** One review session: show front → reveal → rate (again/hard/good/easy) with SM-2. */
function ReviewSession({ cards, onExit }: { cards: FlashcardRow[]; onExit: () => void }) {
  const st = useST();
  const db = useSupabase();
  const { timeZone } = useRegion();
  const { toast } = useToast();
  const [queue, setQueue] = useState<FlashcardRow[]>(cards);
  const [revealed, setRevealed] = useState(false);
  const [shownAt, setShownAt] = useState(() => Date.now());
  const [reviewed, setReviewed] = useState(0);
  const [counts, setCounts] = useState<Record<ReviewRating, number>>({ again: 0, hard: 0, good: 0, easy: 0 });
  const [busy, setBusy] = useState(false);
  const card = queue[0];

  if (!card) {
    return (
      <Card className="mx-auto max-w-xl space-y-4 p-8 text-center">
        <h2 className="text-h3 font-semibold">{st("study.flashcards.sessionComplete")}</h2>
        <p className="text-foreground-secondary">{st("study.flashcards.reviewedCount", { count: reviewed })}</p>
        <div className="flex justify-center gap-2">
          {(["again", "hard", "good", "easy"] as const).map((r) => (
            <Badge key={r} variant="neutral" size="md">
              {st(`study.flashcards.rate.${r}`)}: {counts[r]}
            </Badge>
          ))}
        </div>
        <Button onClick={onExit}>{st("common.actions.done")}</Button>
      </Card>
    );
  }

  const now = new Date();
  const preview = previewIntervals(card, now, timeZone);

  const rate = async (rating: ReviewRating) => {
    setBusy(true);
    try {
      const next = scheduleReview(card, rating, { now: new Date(), timeZone });
      const res = await recordFlashcardReview(db, card, { rating: next.rating, next: next.schedule, durationMs: wallClock() - shownAt });
      setReviewed((n) => n + 1);
      setCounts((c) => ({ ...c, [rating]: c[rating] + 1 }));
      // "Again" cards come back later in this session (with their fresh version).
      setQueue((q) => (rating === "again" ? [...q.slice(1), res.card] : q.slice(1)));
      setRevealed(false);
      setShownAt(wallClock());
    } catch (e) {
      toast({ title: st(errorKey(e)), variant: "error" });
      setQueue((q) => q.slice(1));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex items-center justify-between text-small text-foreground-secondary">
        <span>{st("flashcards.remainingCards", { count: queue.length })}</span>
        <div className="flex items-center gap-1">
          <AlgorithmInfo />
          <Button size="sm" variant="ghost" onClick={onExit}>
            {st("flashcards.endSession")}
          </Button>
        </div>
      </div>
      <Card className="flex min-h-64 flex-col items-center justify-center gap-4 p-8 text-center" aria-live="polite">
        <p className="text-h3 font-medium">{card.front}</p>
        {card.hint && !revealed ? <p className="text-small text-foreground-muted">{st("flashcards.hintLabel", { hint: card.hint })}</p> : null}
        {revealed ? <p className="border-t border-border pt-4 text-body-lg text-foreground-secondary">{card.back}</p> : null}
      </Card>
      {!revealed ? (
        <Button fullWidth size="lg" onClick={() => setRevealed(true)} leadingIcon={<RotateCcw />}>
          {st("study.flashcards.showAnswer")}
        </Button>
      ) : (
        <div className="grid grid-cols-4 gap-2">
          {(["again", "hard", "good", "easy"] as const).map((r) => (
            <Button key={r} variant={r === "again" ? "outline" : r === "good" ? "primary" : "secondary"} disabled={busy} onClick={() => void rate(r)} className="h-auto flex-col py-2">
              <span>{st(`study.flashcards.rate.${r}`)}</span>
              <span className="text-caption opacity-80">{preview[r] === 0 ? st("flashcards.today") : st("flashcards.intervalDays", { count: preview[r] })}</span>
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
