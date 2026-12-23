"use client";

import { Wand2 } from "lucide-react";
import { useState } from "react";
import { Badge, Button, Textarea } from "@syllo/ui";
import { api, apiErrorInfo } from "@/lib/api/client";
import { useT } from "@/lib/i18n/client";
import type { TaskFormValues } from "./task-form-dialog";

interface ParsedDraft {
  title: string;
  subjectId: string | null;
  subjectName: string | null;
  taskType: string;
  dueDate: string | null;
  dueTime: string | null;
  estimatedMinutes: number | null;
  textbookReferences: Array<{ raw: string }>;
  notes: string | null;
  confidence: Record<string, number>;
  missingFields: string[];
  needsClarification: boolean;
  clarificationQuestion: string | null;
}

export interface NaturalParseResult {
  values: Partial<TaskFormValues>;
  /** Fields the parser was unsure about (confidence < 0.6) — highlighted for review. */
  uncertain: string[];
  missing: string[];
  usedAi: boolean;
  question: string | null;
  original: string;
}

/**
 * Natural-language quick add: "fizikas mājasdarbs uz piektdienu 87. lpp." → fills the form
 * below for review. Nothing is saved until the student presses Save.
 */
export function NaturalLanguageBar({ onParsed }: { onParsed: (r: NaturalParseResult) => void }) {
  const t = useT();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<NaturalParseResult | null>(null);

  const parse = async () => {
    const value = text.trim();
    if (!value) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.post<{ draft: ParsedDraft; usedAi: boolean }>("/api/v1/tasks/parse", { text: value });
      const d = res.draft;
      const refs = d.textbookReferences.map((r) => r.raw).join(", ");
      const r: NaturalParseResult = {
        values: {
          title: d.title,
          ...(d.subjectId ? { subjectId: d.subjectId } : {}),
          taskType: d.taskType as TaskFormValues["taskType"],
          dueDate: d.dueDate ?? "",
          dueTime: d.dueTime?.slice(0, 5) ?? "",
          estimatedMinutes: d.estimatedMinutes ? String(d.estimatedMinutes) : "",
          description: [refs, d.notes].filter(Boolean).join("\n"),
        },
        uncertain: Object.entries(d.confidence ?? {})
          .filter(([, c]) => c < 0.6)
          .map(([k]) => k),
        missing: d.missingFields ?? [],
        usedAi: res.usedAi,
        question: d.needsClarification ? d.clarificationQuestion : null,
        original: value,
      };
      setResult(r);
      onParsed(r);
    } catch (e) {
      setError(t(apiErrorInfo(e).messageKey));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2 rounded-[14px] border border-ai/30 bg-ai-soft/40 p-3" data-testid="nl-quick-add">
      <label htmlFor="nl-quick-add" className="flex items-center gap-1.5 text-label text-ai-text">
        <Wand2 aria-hidden className="size-4" /> {t("quickAddWeb.label")}
      </label>
      <div className="flex gap-2">
        <Textarea
          id="nl-quick-add"
          rows={2}
          value={text}
          maxLength={2000}
          placeholder={t("quickAddWeb.placeholder")}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void parse();
            }
          }}
        />
        <Button type="button" variant="ai" className="self-end" loading={busy} disabled={!text.trim()} onClick={() => void parse()}>
          {t("quickAddWeb.fill")}
        </Button>
      </div>
      {error ? <p className="text-small text-urgent-text">{error}</p> : null}
      {result ? (
        <div className="flex flex-wrap items-center gap-2 text-caption text-foreground-secondary" role="status">
          <Badge variant={result.usedAi ? "ai" : "neutral"}>{result.usedAi ? t("quickAddWeb.usedAi") : t("quickAddWeb.usedLexicon")}</Badge>
          <span>{t("quickAddWeb.review")}</span>
          {result.missing.length ? <span className="text-warning-text">{t("quickAddWeb.missing", { fields: result.missing.map((m) => t(`quickAddWeb.fields.${m}`)).join(", ") })}</span> : null}
          {result.question ? <span className="w-full text-foreground">{result.question}</span> : null}
        </div>
      ) : null}
    </div>
  );
}
