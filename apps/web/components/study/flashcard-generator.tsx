"use client";

import { isProRequired, ProUpgradeCard } from "@/components/billing/pro-upgrade-card";
import { useCanUseStudyHelp } from "@/lib/billing/status";
import { createFlashcardDeck, createFlashcards, type FlashcardDeckRow } from "@syllo/database";
import { Badge, Button, Card, Checkbox, Field, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Textarea, useToast } from "@syllo/ui";
import { Sparkles } from "lucide-react";
import { useState } from "react";
import { useInvalidate } from "@/lib/data/queries";
import { useSupabase } from "@/lib/data/supabase-browser";
import { useLocale } from "@/lib/i18n/client";
import { apiErrorKey, isRequiresConfiguration, STUDY_ROOT, useAiStatus, useDecks, useStudyApi } from "@/lib/study/queries";
import { AI_TAG } from "@/lib/study/srs";
import { useST } from "@/lib/study/use-st";
import { AiLabel, AiRequiresConfiguration } from "./common";

interface GeneratedCard {
  front: string;
  back: string;
  hint: string | null;
  tags: string[];
  difficulty: "easy" | "medium" | "hard";
  sourceRef: string | null;
}

const NEW_DECK = "__new__";

/**
 * AI flashcard generation from a topic, an assignment or a document. Shows a preview: nothing
 * is saved until the student picks the cards and a deck. Saved cards are tagged "ai-generated".
 */
export function FlashcardGenerator({
  source,
  defaultSubjectId,
  defaultDeckId,
  defaultDeckTitle,
  onSaved,
}: {
  source: { documentId?: string; taskId?: string };
  defaultSubjectId: string | null;
  defaultDeckId?: string | null;
  defaultDeckTitle?: string;
  onSaved?: (deckId: string) => void;
}) {
  const st = useST();
  const locale = useLocale();
  const db = useSupabase();
  const api = useStudyApi();
  const invalidate = useInvalidate();
  const { toast } = useToast();
  const status = useAiStatus();
  const decks = useDecks();
  const [topic, setTopic] = useState("");
  const [count, setCount] = useState(12);
  const [loading, setLoading] = useState(false);
  const [cards, setCards] = useState<(GeneratedCard & { id: string; keep: boolean })[] | null>(null);
  const [subjectId, setSubjectId] = useState<string | null>(defaultSubjectId);
  const [deckId, setDeckId] = useState<string>(defaultDeckId ?? NEW_DECK);
  const [deckTitle, setDeckTitle] = useState(defaultDeckTitle ?? "");
  const [saving, setSaving] = useState(false);
  const [configMissing, setConfigMissing] = useState(false);
  const [needsPremium, setNeedsPremium] = useState(false);
  const canGenerate = useCanUseStudyHelp("flashcards.advanced");

  const hasSource = Boolean(source.documentId || source.taskId);

  if (status.data?.ai === "requires_configuration" || configMissing) return <AiRequiresConfiguration />;

  const generate = async () => {
    setLoading(true);
    try {
      const res = await api.post<{ cards: GeneratedCard[]; subjectId: string | null }>("/api/v1/study/flashcards/generate", {
        ...source,
        ...(topic.trim() ? { topic: topic.trim() } : {}),
        ...(defaultSubjectId ? { subjectId: defaultSubjectId } : {}),
        count,
        locale,
      });
      setCards(res.cards.map((c) => ({ ...c, id: crypto.randomUUID(), keep: true })));
      setSubjectId(res.subjectId ?? defaultSubjectId);
    } catch (e) {
      if (isRequiresConfiguration(e)) setConfigMissing(true);
      else if (isProRequired(e)) setNeedsPremium(true);
      else toast({ title: st(apiErrorKey(e)), variant: "error" });
    } finally {
      setLoading(false);
    }
  };

  const save = async () => {
    if (!cards) return;
    setSaving(true);
    try {
      let target: FlashcardDeckRow | { id: string };
      if (deckId === NEW_DECK) {
        target = await createFlashcardDeck(db, { title: (deckTitle.trim() || topic.trim() || st("flashcards.untitledDeck")).slice(0, 200), subject_id: subjectId, document_id: source.documentId ?? null, origin: "ai" });
      } else target = { id: deckId };
      const keep = cards.filter((c) => c.keep && c.front.trim() && c.back.trim());
      await createFlashcards(
        db,
        keep.map((c, i) => ({
          deck_id: target.id,
          front: c.front.trim().slice(0, 2000),
          back: c.back.trim().slice(0, 4000),
          hint: c.hint,
          tags: [AI_TAG, ...c.tags.slice(0, 5)],
          sort_order: i,
        })),
      );
      await invalidate(STUDY_ROOT);
      toast({ title: st("flashcards.savedCards", { count: keep.length }), variant: "success" });
      setCards(null);
      onSaved?.(target.id);
    } catch {
      toast({ title: st("errors.server.description"), variant: "error" });
    } finally {
      setSaving(false);
    }
  };

  // AI generation is Premium; manual decks stay free.
  if (!cards && (needsPremium || canGenerate === false)) return <ProUpgradeCard feature="studyTools" />;

  if (!cards) {
    return (
      <div className="space-y-3">
        {!hasSource ? (
          <Field label={st("flashcards.topic")} hint={st("flashcards.topicHint")}>
            <Input value={topic} onChange={(e) => setTopic(e.target.value)} maxLength={500} />
          </Field>
        ) : null}
        <Field label={st("flashcards.count")}>
          <Input type="number" min={1} max={40} value={count} onChange={(e) => setCount(Math.max(1, Math.min(40, Number(e.target.value) || 1)))} className="w-24" />
        </Field>
        <Button variant="ai" leadingIcon={<Sparkles />} loading={loading} loadingText={st("ai.thinking")} disabled={!hasSource && !topic.trim()} onClick={generate}>
          {st("flashcards.generate")}
        </Button>
      </div>
    );
  }

  const kept = cards.filter((c) => c.keep).length;
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <AiLabel />
        <span className="text-caption text-foreground-muted">{st("flashcards.reviewBeforeSaving")}</span>
      </div>
      <ul className="space-y-2">
        {cards.map((c, i) => (
          <li key={c.id}>
            <Card variant="muted" className="flex gap-3 p-3">
              <Checkbox checked={c.keep} onCheckedChange={(v) => setCards((cur) => cur!.map((x, j) => (j === i ? { ...x, keep: v === true } : x)))} aria-label={st("flashcards.keepCard")} className="mt-1" />
              <div className="min-w-0 flex-1 space-y-1.5">
                <Input value={c.front} onChange={(e) => setCards((cur) => cur!.map((x, j) => (j === i ? { ...x, front: e.target.value } : x)))} aria-label={st("flashcards.front")} />
                <Textarea rows={2} value={c.back} onChange={(e) => setCards((cur) => cur!.map((x, j) => (j === i ? { ...x, back: e.target.value } : x)))} aria-label={st("flashcards.back")} />
                <div className="flex gap-1.5">
                  <Badge variant="outline">{st(`difficulty.${c.difficulty}`)}</Badge>
                  {c.sourceRef ? <Badge variant="neutral">{c.sourceRef}</Badge> : null}
                </div>
              </div>
            </Card>
          </li>
        ))}
      </ul>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={st("flashcards.deck")}>
          {(p) => (
            <Select value={deckId} onValueChange={setDeckId}>
              <SelectTrigger id={p.id}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NEW_DECK}>{st("flashcards.newDeck")}</SelectItem>
                {(decks.data ?? []).map((d) => (
                  <SelectItem key={d.id} value={d.id}>
                    {d.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </Field>
        {deckId === NEW_DECK ? (
          <Field label={st("flashcards.deckTitle")}>
            <Input value={deckTitle} onChange={(e) => setDeckTitle(e.target.value)} maxLength={200} />
          </Field>
        ) : null}
      </div>
      <div className="flex gap-2">
        <Button onClick={save} loading={saving} disabled={kept === 0}>
          {st("flashcards.saveCards", { count: kept })}
        </Button>
        <Button variant="ghost" onClick={() => setCards(null)}>
          {st("common.actions.discard")}
        </Button>
      </div>
    </div>
  );
}
