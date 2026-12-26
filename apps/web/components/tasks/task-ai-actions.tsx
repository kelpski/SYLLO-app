"use client";

import { createSubtask, updateTask, type TaskRow } from "@syllo/database";
import { BookOpenCheck, Brain, FileQuestion, FolderOpen, Plus, Sparkles, Timer, Wand2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Badge, Button, Card, Skeleton, Switch, useToast } from "@syllo/ui";
import { MathMarkdown } from "@/components/assistant/math-markdown-lazy";
import { isAiLimitReached, ProUpgradeCard } from "@/components/billing/pro-upgrade-card";
import { api, apiErrorInfo } from "@/lib/api/client";
import { useInvalidate } from "@/lib/data/queries";
import { useSupabase } from "@/lib/data/supabase-browser";
import { useFormat } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { withContentKeys } from "@syllo/utils";

interface Explanation {
  mode: "direct" | "socratic";
  explanation: string;
  steps: Array<{ title: string; content: string }>;
  hints: string[];
  checkQuestions: string[];
  keyTerms: Array<{ term: string; definition: string }>;
}
type Result =
  | { action: "explain"; explanation: Explanation }
  | { action: "breakDown"; subtasks: Array<{ title: string; estimatedMinutes: number | null; order: number }>; rationale: string | null }
  | { action: "estimate"; estimate: { minutes: number; basis: "default" | "personalised"; sampleSize: number } };

/** AI help on the task page: explain / break down / estimate run in place; study tools deep-link. */
export function TaskAiActions({ task, stepCount }: { task: TaskRow; stepCount: number }) {
  const t = useT();
  const f = useFormat();
  const db = useSupabase();
  const invalidate = useInvalidate();
  const { toast } = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [limitReached, setLimitReached] = useState(false);
  const [socratic, setSocratic] = useState(false);
  const [added, setAdded] = useState<Set<number>>(new Set());

  const run = async (action: "explain" | "breakDown" | "estimate") => {
    setBusy(action);
    setError(null);
    setResult(null);
    setLimitReached(false);
    setAdded(new Set());
    try {
      setResult(await api.post<Result>(`/api/v1/tasks/${task.id}/ai`, { action, ...(action === "explain" ? { socratic } : {}) }));
    } catch (e) {
      if (isAiLimitReached(e)) setLimitReached(true);
      else setError(t(apiErrorInfo(e).messageKey));
    } finally {
      setBusy(null);
    }
  };

  const addSteps = async (items: Array<{ title: string; estimatedMinutes: number | null; index: number }>) => {
    try {
      let order = stepCount;
      for (const s of items) {
        await createSubtask(db, { task_id: task.id, title: s.title.slice(0, 300), sort_order: order++, origin: "ai", estimated_minutes: s.estimatedMinutes });
      }
      setAdded((prev) => new Set([...prev, ...items.map((i) => i.index)]));
      await invalidate("task", "tasks");
      toast({ title: t("taskAi.stepsAdded", { count: items.length }), variant: "success" });
    } catch (e) {
      toast({ title: t(apiErrorInfo(e).messageKey), variant: "error" });
    }
  };

  const ACTIONS = [
    { key: "breakDown", label: "tasks.actions.breakDown", icon: Wand2 },
    { key: "explain", label: "tasks.actions.explain", icon: Brain },
    { key: "estimate", label: "tasks.actions.estimateTime", icon: Timer },
  ] as const;

  return (
    <section className="space-y-3" data-testid="task-ai">
      <h3 className="flex items-center gap-1.5 text-label">
        <Sparkles aria-hidden className="size-4 text-ai-text" />
        {t("ai.name")}
      </h3>
      <div className="flex flex-wrap gap-2">
        {ACTIONS.map(({ key, label, icon: Icon }) => (
          <Button key={key} size="sm" variant="secondary" leadingIcon={<Icon />} loading={busy === key} disabled={busy !== null} onClick={() => void run(key)}>
            {t(label)}
          </Button>
        ))}
        <Button asChild size="sm" variant="secondary" leadingIcon={<BookOpenCheck />}>
          <Link href={`/exam-prep?tab=flashcards&taskId=${task.id}`}>{t("tasks.actions.generateFlashcards")}</Link>
        </Button>
        <Button asChild size="sm" variant="secondary" leadingIcon={<FileQuestion />}>
          <Link href={`/exam-prep?tab=tests&taskId=${task.id}`}>{t("tasks.actions.generateQuiz")}</Link>
        </Button>
        <Button asChild size="sm" variant="ghost" leadingIcon={<FolderOpen />}>
          <Link href="/study-materials">{t("taskAi.materials")}</Link>
        </Button>
      </div>
      <label className="flex items-center gap-2 text-caption text-foreground-secondary">
        <Switch checked={socratic} onCheckedChange={setSocratic} aria-label={t("taskAi.socratic")} />
        {t("taskAi.socratic")}
      </label>

      {busy && busy !== "estimate" ? <Skeleton className="h-24" /> : null}
      {limitReached ? <ProUpgradeCard feature="assistant" limit compact /> : null}
      {error ? <p className="text-small text-urgent-text" role="alert">{error}</p> : null}

      {result?.action === "explain" ? (
        <Card variant="ai" padding="md" className="space-y-3">
          <MathMarkdown text={result.explanation.explanation} />
          {result.explanation.steps.length ? (
            <ol className="list-decimal space-y-2 pl-5 text-small">
              {withContentKeys(result.explanation.steps, (s) => s.title).map(({ key, item: s }) => (
                <li key={key}>
                  <p className="font-medium">{s.title}</p>
                  <MathMarkdown text={s.content} className="text-foreground-secondary" />
                </li>
              ))}
            </ol>
          ) : null}
          {result.explanation.hints.length ? (
            <div className="text-small">
              <p className="font-medium">{t("taskAi.hints")}</p>
              <ul className="list-disc pl-5 text-foreground-secondary">
                {withContentKeys(result.explanation.hints).map(({ key, item: h }) => (
                  <li key={key}>{h}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {result.explanation.checkQuestions.length ? (
            <div className="text-small">
              <p className="font-medium">{t("taskAi.checkYourself")}</p>
              <ul className="list-disc pl-5 text-foreground-secondary">
                {withContentKeys(result.explanation.checkQuestions).map(({ key, item: h }) => (
                  <li key={key}>{h}</li>
                ))}
              </ul>
            </div>
          ) : null}
          <p className="text-caption text-foreground-muted">{t("ai.disclaimers.explanations")}</p>
        </Card>
      ) : null}

      {result?.action === "breakDown" ? (
        <Card variant="ai" padding="md" className="space-y-2">
          {result.rationale ? <p className="text-small text-foreground-secondary">{result.rationale}</p> : null}
          <ul className="space-y-1.5">
            {withContentKeys(result.subtasks, (s) => s.title).map(({ key, item: s }, i) => (
              <li key={key} className="flex items-center gap-2">
                <span className="flex-1 text-body">{s.title}</span>
                {s.estimatedMinutes ? <Badge>{f.duration(s.estimatedMinutes)}</Badge> : null}
                <Button size="sm" variant="ghost" leadingIcon={<Plus />} disabled={added.has(i)} onClick={() => void addSteps([{ ...s, index: i }])}>
                  {added.has(i) ? t("taskAi.added") : t("common.actions.add")}
                </Button>
              </li>
            ))}
          </ul>
          {result.subtasks.length > 1 ? (
            <Button size="sm" variant="ai" disabled={added.size === result.subtasks.length} onClick={() => void addSteps(result.subtasks.map((s, index) => ({ ...s, index })).filter((s) => !added.has(s.index)))}>
              {t("taskAi.addAll")}
            </Button>
          ) : null}
        </Card>
      ) : null}

      {result?.action === "estimate" ? (
        <Card padding="md" className="flex flex-wrap items-center gap-3">
          <div className="flex-1">
            <p className="text-body font-semibold">{t("taskAi.estimate", { duration: f.duration(result.estimate.minutes) })}</p>
            <p className="text-caption text-foreground-muted">
              {result.estimate.basis === "personalised" ? t("taskAi.estimatePersonal", { count: result.estimate.sampleSize }) : t("taskAi.estimateDefault")}
            </p>
          </div>
          <Button
            size="sm"
            variant="secondary"
            disabled={task.estimated_minutes === result.estimate.minutes}
            onClick={async () => {
              try {
                await updateTask(db, task.id, { estimated_minutes: result.estimate.minutes }, { expectedVersion: task.version });
                await invalidate("task", "tasks", "planning");
                toast({ title: t("tasks.toasts.updated"), variant: "success" });
              } catch (e) {
                toast({ title: t(apiErrorInfo(e).messageKey), variant: "error" });
              }
            }}
          >
            {t("taskAi.useEstimate")}
          </Button>
        </Card>
      ) : null}
    </section>
  );
}
