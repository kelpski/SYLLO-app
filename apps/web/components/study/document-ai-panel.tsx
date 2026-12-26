"use client";

import { isProRequired, ProUpgradeCard } from "@/components/billing/pro-upgrade-card";
import { useHasEntitlement } from "@/lib/billing/status";
import { Badge, Button, Card, Textarea, useToast } from "@syllo/ui";
import { BookOpenCheck, FileQuestion, Send, Sparkles } from "lucide-react";
import { useState } from "react";
import { useFormat } from "@/lib/format";
import { useLocale } from "@/lib/i18n/client";
import { apiErrorKey, isRequiresConfiguration, useAiStatus, useStudyApi } from "@/lib/study/queries";
import { useST } from "@/lib/study/use-st";
import { AiLabel, AiRequiresConfiguration, InfoNote } from "./common";
import { withContentKeys } from "@syllo/utils";

interface Citation {
  ref: number;
  chunkId: string;
  documentId: string;
  documentTitle: string;
  pageNumber: number | null;
  quote: string;
}

interface Answer {
  question: string;
  answer: string;
  answeredFromMaterial: boolean;
  citations: Citation[];
}

/** Q&A restricted to the student's own chunks; every answer shows its sources. */
export function AskPanel({ documentIds, titles, onCite }: { documentIds: readonly string[]; titles: Record<string, string>; onCite: (c: Citation) => void }) {
  const st = useST();
  const locale = useLocale();
  const api = useStudyApi();
  const { toast } = useToast();
  const status = useAiStatus();
  const [question, setQuestion] = useState("");
  const [history, setHistory] = useState<(Answer & { id: string })[]>([]);
  const [loading, setLoading] = useState(false);
  const [configMissing, setConfigMissing] = useState(false);
  const [needsPro, setNeedsPro] = useState(false);
  const hasAnalysis = useHasEntitlement("documents.analysis");

  if (status.data?.ai === "requires_configuration" || configMissing) return <AiRequiresConfiguration />;
  if (needsPro || hasAnalysis === false) return <ProUpgradeCard feature="documentAnalysis" compact />;

  const ask = async () => {
    const q = question.trim();
    if (q.length < 3) return;
    setLoading(true);
    try {
      const res = await api.post<Omit<Answer, "question">>("/api/v1/documents/ask", { question: q, documentIds, locale });
      setHistory((h) => [...h, { id: crypto.randomUUID(), question: q, ...res }]);
      setQuestion("");
    } catch (e) {
      if (isRequiresConfiguration(e)) setConfigMissing(true);
      else if (isProRequired(e)) setNeedsPro(true);
      else toast({ title: st(apiErrorKey(e)), variant: "error" });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-1.5 text-caption text-foreground-muted">
        <span>{st("ask.scope")}</span>
        {documentIds.map((id) => (
          <Badge key={id} variant="neutral">
            {titles[id] ?? "…"}
          </Badge>
        ))}
      </div>
      <div className="min-h-0 flex-1 space-y-4 overflow-auto">
        {history.length === 0 ? <InfoNote>{st("ask.intro")}</InfoNote> : null}
        {history.map((a) => (
          <div key={a.id} className="space-y-2">
            <p className="ml-auto w-fit max-w-[90%] rounded-card bg-primary-soft px-3 py-2 text-small">{a.question}</p>
            <Card variant="ai" className="space-y-2 p-3">
              <AiLabel />
              <p className="whitespace-pre-wrap text-small">{a.answer}</p>
              {!a.answeredFromMaterial ? <p className="text-caption text-warning-text">{st("ask.notInMaterial")}</p> : null}
              {a.citations.length ? (
                <div className="space-y-1">
                  <p className="text-caption font-medium text-foreground-secondary">{st("ask.sources")}</p>
                  <ul className="space-y-1">
                    {a.citations.map((c) => (
                      <li key={c.ref}>
                        <button type="button" onClick={() => onCite(c)} className="w-full rounded-control border border-border bg-card px-2 py-1.5 text-left text-caption hover:bg-hover">
                          <span className="font-medium">
                            [{c.ref}] {c.documentTitle}
                            {c.pageNumber ? ` · ${st("viewer.pageShort", { page: c.pageNumber })}` : ""}
                          </span>
                          <span className="line-clamp-2 italic text-foreground-secondary">“{c.quote}”</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </Card>
          </div>
        ))}
      </div>
      <form
        className="flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void ask();
        }}
      >
        <Textarea
          rows={2}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder={st("ask.placeholder")}
          aria-label={st("ask.placeholder")}
          maxLength={1000}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void ask();
            }
          }}
        />
        <Button type="submit" loading={loading} disabled={question.trim().length < 3} aria-label={st("ask.send")}>
          <Send />
        </Button>
      </form>
    </div>
  );
}

interface Summary {
  title: string;
  summary: string;
  keyConcepts: { concept: string; explanation: string; pageRefs: number[] }[];
  sections: { heading: string; summary: string; pageRefs: number[] }[];
  definitions: { term: string; definition: string; pageRef: number | null }[];
  possibleExamQuestions: string[];
  containsInstructionsToAi: boolean;
}

interface StoredSummary {
  summary: Summary;
  generatedAt: string;
  truncated: boolean;
}

/** Reads the cached summary from `documents.ai_summary` (null when missing or malformed). */
export function parseStoredSummary(raw: unknown, generatedAt: string | null): StoredSummary | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as { summary?: Partial<Summary>; truncated?: boolean };
  if (!r.summary || typeof r.summary.summary !== "string") return null;
  return {
    summary: { title: "", keyConcepts: [], sections: [], definitions: [], possibleExamQuestions: [], containsInstructionsToAi: false, ...r.summary } as Summary,
    truncated: r.truncated === true,
    generatedAt: generatedAt ?? "",
  };
}

/**
 * AI summary + key concepts with page references. Saved on the document (`documents.ai_summary`),
 * so it is shared across devices and costs AI usage only when (re)generated.
 */
export function SummaryPanel({
  documentId,
  stored,
  hasText,
  onPage,
  onSaved,
}: {
  documentId: string;
  stored: StoredSummary | null;
  hasText: boolean;
  onPage: (p: number) => void;
  onSaved: () => void;
}) {
  const st = useST();
  const locale = useLocale();
  const fmt = useFormat();
  const api = useStudyApi();
  const { toast } = useToast();
  const status = useAiStatus();
  const [fresh, setFresh] = useState<StoredSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [configMissing, setConfigMissing] = useState(false);
  const [needsPro, setNeedsPro] = useState(false);
  const hasAnalysis = useHasEntitlement("documents.analysis");
  const data = fresh ?? stored;
  const aiAvailable = status.data?.ai !== "requires_configuration" && !configMissing;

  if (!data && !aiAvailable) return <AiRequiresConfiguration />;
  // A summary generated earlier stays readable; generating a new one needs Pro.
  if (!data && (needsPro || hasAnalysis === false)) return <ProUpgradeCard feature="documentAnalysis" compact />;
  if (!data && !hasText) return <InfoNote>{st("materials.processing.no_text")}</InfoNote>;

  const generate = async () => {
    setLoading(true);
    try {
      const res = await api.post<{ summary: Summary; generatedAt: string; truncated: boolean }>(`/api/v1/documents/${documentId}/summary`, { locale });
      setFresh(res);
      onSaved();
    } catch (e) {
      if (isRequiresConfiguration(e)) setConfigMissing(true);
      else if (isProRequired(e)) setNeedsPro(true);
      else toast({ title: st(apiErrorKey(e)), variant: "error" });
    } finally {
      setLoading(false);
    }
  };

  const pages = (refs: readonly number[]) =>
    refs.length ? (
      <span className="ml-1 inline-flex flex-wrap gap-1">
        {refs.map((p) => (
          <button key={p} type="button" onClick={() => onPage(p)} className="rounded bg-background-secondary px-1.5 text-caption text-primary-text hover:underline">
            {st("viewer.pageShort", { page: p })}
          </button>
        ))}
      </span>
    ) : null;

  if (!data) {
    return (
      <div className="space-y-3">
        <p className="text-small text-foreground-secondary">{st("summary.intro")}</p>
        <Button variant="ai" leadingIcon={<Sparkles />} loading={loading} loadingText={st("ai.thinking")} onClick={generate}>
          {st("summary.generate")}
        </Button>
      </div>
    );
  }

  const s = data.summary;
  return (
    <div className="space-y-4 text-small">
      <div className="flex flex-wrap items-center gap-2">
        <AiLabel />
        {data.generatedAt ? <span className="text-caption text-foreground-muted">{st("summary.generatedOn", { date: fmt.date(data.generatedAt, "short") })}</span> : null}
        {aiAvailable && hasText ? (
          <Button size="sm" variant="ghost" onClick={generate} loading={loading}>
            {st("summary.regenerate")}
          </Button>
        ) : null}
      </div>
      {s.containsInstructionsToAi ? <p className="text-caption text-warning-text">{st("summary.injectionNote")}</p> : null}
      {data.truncated ? <InfoNote>{st("summary.truncated")}</InfoNote> : null}
      <p className="whitespace-pre-wrap">{s.summary}</p>
      {s.keyConcepts.length ? (
        <section>
          <h3 className="mb-1.5 flex items-center gap-1.5 font-semibold">
            <BookOpenCheck aria-hidden className="size-4" /> {st("summary.keyConcepts")}
          </h3>
          <ul className="space-y-2">
            {withContentKeys(s.keyConcepts, (k) => k.concept).map(({ key, item: k }) => (
              <li key={key}>
                <span className="font-medium">{k.concept}</span>
                {pages(k.pageRefs)}
                <p className="text-foreground-secondary">{k.explanation}</p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {s.definitions.length ? (
        <section>
          <h3 className="mb-1.5 font-semibold">{st("summary.definitions")}</h3>
          <dl className="space-y-1.5">
            {withContentKeys(s.definitions, (d) => d.term).map(({ key, item: d }) => (
              <div key={key}>
                <dt className="inline font-medium">{d.term}</dt>
                {d.pageRef ? pages([d.pageRef]) : null}
                <dd className="text-foreground-secondary">{d.definition}</dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}
      {s.sections.length ? (
        <section>
          <h3 className="mb-1.5 font-semibold">{st("summary.sections")}</h3>
          <ul className="space-y-1.5">
            {withContentKeys(s.sections, (sec) => sec.heading).map(({ key, item: sec }) => (
              <li key={key}>
                <span className="font-medium">{sec.heading}</span>
                {pages(sec.pageRefs)}
                <p className="text-foreground-secondary">{sec.summary}</p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {s.possibleExamQuestions.length ? (
        <section>
          <h3 className="mb-1.5 flex items-center gap-1.5 font-semibold">
            <FileQuestion aria-hidden className="size-4" /> {st("summary.examQuestions")}
          </h3>
          <ul className="list-disc space-y-1 pl-5 text-foreground-secondary">
            {withContentKeys(s.possibleExamQuestions).map(({ key, item: q }) => (
              <li key={key}>{q}</li>
            ))}
          </ul>
        </section>
      ) : null}
      <InfoNote>{st("ai.disclaimers.general")}</InfoNote>
    </div>
  );
}
