"use client";

import {
  createSubtask,
  deleteSubtask,
  setSubtaskCompleted,
  setTaskProgress,
  isTaskOverdue,
  type Json,
  type TaskWithDetails,
} from "@syllo/database";
import {
  Archive,
  ArchiveRestore,
  BookOpenCheck,
  Brain,
  CalendarClock,
  Copy,
  FileQuestion,
  History,
  Lock,
  Pencil,
  Plus,
  Sparkles,
  Timer,
  Trash2,
  Wand2,
  X,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import {
  AnimatedCheck,
  Badge,
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  ErrorState,
  IconButton,
  Input,
  PriorityBadge,
  ProgressBar,
  Skeleton,
  Slider,
  SubjectChip,
  Textarea,
  Tooltip,
  cn,
} from "@syllo/ui";
import { useRegion } from "@/components/app-session";
import { errorKey, useInvalidate, useTask, useTaskHistory } from "@/lib/data/queries";
import { useSupabase } from "@/lib/data/supabase-browser";
import { useFormat } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { hexToColorKey } from "@/lib/subjects/appearance";
import { daysBetweenDates, effectivePriority } from "@/lib/tasks/filters";
import { useTaskActions } from "@/lib/tasks/use-task-actions";
import { localIsoDate, zonedTimeToInstant } from "@/lib/time";
import { useNow } from "@/lib/use-now";
import { TaskFormDialog } from "./task-form-dialog";

interface ExplanationMessage {
  key: string;
  params?: Record<string, string | number>;
}

function explanationMessages(value: Json | null): ExplanationMessage[] {
  const list = Array.isArray(value) ? value : value && typeof value === "object" && Array.isArray((value as { reasons?: unknown }).reasons) ? (value as { reasons: unknown[] }).reasons : [];
  return list.filter((m): m is ExplanationMessage => !!m && typeof m === "object" && typeof (m as { key?: unknown }).key === "string") as ExplanationMessage[];
}

function suggestedSteps(value: Json | null): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((s) => (typeof s === "string" ? s : s && typeof s === "object" && typeof (s as { title?: unknown }).title === "string" ? (s as { title: string }).title : null))
    .filter((s): s is string => Boolean(s));
}

/** AI actions are wired in stage 2B (packages/ai); until then they are visibly unavailable. */
const AI_ACTIONS = [
  { key: "tasks.actions.breakDown", icon: Wand2 },
  { key: "tasks.actions.explain", icon: Brain },
  { key: "tasks.actions.estimateTime", icon: Timer },
  { key: "tasks.actions.generateFlashcards", icon: BookOpenCheck },
  { key: "tasks.actions.generateQuiz", icon: FileQuestion },
] as const;

export function TaskDetail({ taskId, onClose, onDeleted }: { taskId: string; onClose?: () => void; onDeleted?: () => void }) {
  const t = useT();
  const f = useFormat();
  const db = useSupabase();
  const invalidate = useInvalidate();
  const actions = useTaskActions();
  const { timeZone } = useRegion();
  const now = useNow();
  const query = useTask(taskId);
  const history = useTaskHistory(taskId);
  const [editOpen, setEditOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [newStep, setNewStep] = useState("");
  const [notes, setNotes] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);

  if (query.isPending) {
    return (
      <div className="space-y-4 p-6" aria-busy>
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="h-4 w-1/3" />
        <Skeleton className="h-32" />
      </div>
    );
  }
  if (query.isError) {
    return <ErrorState title={t("errors.notFound.title")} description={t(errorKey(query.error))} onRetry={() => query.refetch()} retryLabel={t("common.actions.retry")} />;
  }

  const task: TaskWithDetails = query.data;
  const today = localIsoDate(now, timeZone);
  const done = task.status === "completed";
  const archived = task.status === "archived";
  const overdue = isTaskOverdue(task, today);
  const priority = effectivePriority(task);
  const subjectColor = task.subject ? hexToColorKey(task.subject.color, task.subject.name) : null;
  const steps = task.task_subtasks;
  const stepsDone = steps.filter((s) => s.is_completed).length;
  const reasons = explanationMessages(task.priority_explanation);
  const aiSteps = suggestedSteps(task.ai_suggested_steps);

  const countdown = (() => {
    if (!task.due_date || done) return null;
    if (overdue) return t("tasks.details.overdueBy", { days: daysBetweenDates(task.due_date, today) });
    if (task.due_time) {
      const ms = zonedTimeToInstant(task.due_date, task.due_time, timeZone).getTime() - now.getTime();
      if (ms > 0 && ms < 48 * 3_600_000) return t("tasksPage.dueInHours", { hours: Math.max(1, Math.round(ms / 3_600_000)) });
    }
    return t("tasks.details.dueIn", { relative: f.relativeDay(task.due_date, today) });
  })();

  const subtaskOp = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } finally {
      await invalidate("task", "tasks");
    }
  };

  return (
    <article className="flex flex-col gap-6 p-6">
      <header className="flex items-start gap-3">
        <AnimatedCheck
          size="lg"
          checked={done}
          disabled={archived}
          color={subjectColor ? `var(--color-subject-${subjectColor})` : undefined}
          label={t(done ? "common.a11y.markIncomplete" : "common.a11y.markComplete", { title: task.title })}
          onCheckedChange={(c) => void (c ? actions.complete(task) : actions.reopen(task))}
        />
        <div className="min-w-0 flex-1 space-y-2">
          <h2 className={cn("text-h3 leading-tight", done && "text-foreground-muted line-through")}>{task.title}</h2>
          <div className="flex flex-wrap items-center gap-2">
            {task.subject && subjectColor ? <SubjectChip name={task.subject.name} color={subjectColor} /> : null}
            <Badge variant="outline">{task.custom_type_label ?? t(`tasks.types.${task.task_type}`)}</Badge>
            {priority ? <PriorityBadge level={priority} label={t(`priority.levels.${priority}`)} /> : null}
            {archived ? <Badge>{t("tasks.statuses.archived")}</Badge> : null}
          </div>
        </div>
        {onClose ? (
          <IconButton label={t("common.actions.close")} onClick={onClose}>
            <X />
          </IconButton>
        ) : null}
      </header>

      {countdown ? (
        <div className={cn("flex items-center gap-3 rounded-[14px] px-4 py-3", overdue ? "bg-urgent-soft text-urgent-text" : "bg-primary-soft text-primary-text")}>
          <CalendarClock aria-hidden className="size-5" />
          <div>
            <p className="text-body font-semibold">{countdown}</p>
            <p className="text-caption opacity-80">
              {f.dateOnly(task.due_date!, "weekdayDayMonth")}
              {task.due_time ? ` · ${task.due_time.slice(0, 5)}` : ""}
            </p>
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" leadingIcon={<Pencil />} onClick={() => setEditOpen(true)}>
          {t("common.actions.edit")}
        </Button>
        <Button size="sm" variant="outline" leadingIcon={<Copy />} onClick={() => void actions.duplicate(task)}>
          {t("tasks.actions.duplicate")}
        </Button>
        {archived ? (
          <Button size="sm" variant="outline" leadingIcon={<ArchiveRestore />} onClick={() => void actions.unarchive(task)}>
            {t("tasks.actions.restore")}
          </Button>
        ) : (
          <Button size="sm" variant="outline" leadingIcon={<Archive />} onClick={() => void actions.archive(task)}>
            {t("tasks.actions.archive")}
          </Button>
        )}
        <Button size="sm" variant="ghost" className="text-urgent-text" leadingIcon={<Trash2 />} onClick={() => setConfirmDelete(true)}>
          {t("common.actions.delete")}
        </Button>
        <Button asChild size="sm" variant="ghost">
          <Link href={`/focus?task=${task.id}`}>
            <Timer />
            {t("tasks.actions.startFocus")}
          </Link>
        </Button>
      </div>

      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-small sm:grid-cols-3">
        {[
          [t("tasks.fields.estimatedDuration"), task.estimated_minutes ? f.duration(task.estimated_minutes) : t("common.states.notSet")],
          [t("tasks.fields.difficulty"), task.difficulty ? t(`tasks.difficulty.${task.difficulty}`) : t("common.states.notSet")],
          [t("tasks.fields.importance"), task.importance ? `${task.importance} / 5` : t("common.states.notSet")],
          [t("tasks.fields.source"), t(`tasks.sources.${task.source}`)],
          [t("tasks.fields.status"), t(`tasks.statuses.${task.status}`)],
          [t("tasksPage.created"), f.date(task.created_at, "short")],
        ].map(([label, value]) => (
          <div key={label}>
            <dt className="text-caption text-foreground-muted">{label}</dt>
            <dd className="font-medium">{value}</dd>
          </div>
        ))}
      </dl>

      {!done && !archived ? (
        <section className="space-y-2">
          <div className="flex items-center justify-between text-small">
            <span className="font-medium">{t("tasks.fields.progress")}</span>
            <span className="tabular-nums text-foreground-muted">{progress ?? task.progress_percent}%</span>
          </div>
          <Slider
            value={[progress ?? task.progress_percent]}
            step={5}
            max={100}
            thumbLabels={[t("tasks.fields.progress")]}
            onValueChange={([v]) => setProgress(v ?? 0)}
            onValueCommit={([v]) => void subtaskOp(() => setTaskProgress(db, task.id, v ?? 0)).then(() => setProgress(null))}
          />
        </section>
      ) : null}

      {priority && reasons.length ? (
        <section className="space-y-2">
          <h3 className="text-label">{t("priority.explanationTitle")}</h3>
          <ul className="space-y-1 text-small text-foreground-secondary">
            {reasons.map((r, i) => (
              <li key={i}>• {t(r.key, r.params)}</li>
            ))}
          </ul>
          <p className="text-caption text-foreground-muted">{task.manual_priority ? t("priority.manual") : t("priority.automatic")}</p>
        </section>
      ) : null}

      {task.description ? (
        <section className="space-y-1.5">
          <h3 className="text-label">{t("tasksPage.form.details")}</h3>
          <p className="whitespace-pre-wrap text-body text-foreground-secondary">{task.description}</p>
        </section>
      ) : null}

      {task.original_instructions ? (
        <section className="space-y-2">
          <h3 className="flex items-center gap-1.5 text-label">
            <Lock aria-hidden className="size-3.5" />
            {t("tasks.details.originalInstructions")}
          </h3>
          <blockquote className="whitespace-pre-wrap rounded-[12px] border border-border bg-background-secondary px-4 py-3 text-body" aria-readonly>
            {task.original_instructions}
          </blockquote>
          <p className="text-caption text-foreground-muted">{t("tasks.details.originalInstructionsNote")}</p>
        </section>
      ) : null}

      {task.ai_summary || aiSteps.length ? (
        <Card variant="ai" padding="md" className="space-y-2">
          <p className="flex items-center gap-1.5 text-label text-ai-text">
            <Sparkles aria-hidden className="size-4" /> {t("ai.label")}
          </p>
          {task.ai_summary ? <p className="text-body">{task.ai_summary}</p> : null}
          {aiSteps.length ? (
            <ol className="list-decimal space-y-1 pl-5 text-small">
              {aiSteps.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ol>
          ) : null}
        </Card>
      ) : null}

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-label">{t("tasks.fields.subtasks")}</h3>
          {steps.length ? <span className="text-caption text-foreground-muted">{t("tasks.details.subtaskProgress", { done: stepsDone, total: steps.length })}</span> : null}
        </div>
        {steps.length ? <ProgressBar value={stepsDone} max={steps.length} label={t("tasks.fields.subtasks")} tone="success" /> : null}
        <ul className="space-y-1">
          {steps.map((s) => (
            <li key={s.id} className="group flex items-center gap-3 rounded-[10px] px-2 py-1.5 hover:bg-hover">
              <Checkbox
                checked={s.is_completed}
                aria-label={s.title}
                onCheckedChange={(c) => void subtaskOp(() => setSubtaskCompleted(db, s.id, c === true))}
              />
              <span className={cn("flex-1 text-body", s.is_completed && "text-foreground-muted line-through")}>{s.title}</span>
              {s.origin === "ai" ? <Badge variant="ai">{t("ai.label")}</Badge> : null}
              <IconButton size="sm" className="opacity-0 group-hover:opacity-100" label={t("common.actions.remove")} onClick={() => void subtaskOp(() => deleteSubtask(db, s.id))}>
                <X />
              </IconButton>
            </li>
          ))}
        </ul>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const title = newStep.trim();
            if (!title) return;
            setNewStep("");
            void subtaskOp(() => createSubtask(db, { task_id: task.id, title: title.slice(0, 300), sort_order: steps.length }));
          }}
        >
          <Input value={newStep} maxLength={300} placeholder={t("tasks.actions.addSubtask")} onChange={(e) => setNewStep(e.target.value)} aria-label={t("tasks.actions.addSubtask")} />
          <Button type="submit" variant="secondary" leadingIcon={<Plus />} disabled={!newStep.trim()}>
            {t("common.actions.add")}
          </Button>
        </form>
      </section>

      <section className="space-y-2">
        <h3 className="text-label">{t("tasks.fields.notes")}</h3>
        <Textarea
          rows={3}
          value={notes ?? task.notes ?? ""}
          placeholder={t("tasksPage.notesPlaceholder")}
          onChange={(e) => setNotes(e.target.value)}
          onBlur={() => {
            if (notes !== null && notes !== (task.notes ?? "")) void actions.update(task, { notes: notes.trim() || null }).then(() => setNotes(null));
          }}
        />
      </section>

      {/* TODO(stage2B): enable through @syllo/ai with server-side tool confirmation. */}
      <section className="space-y-2">
        <h3 className="flex items-center gap-1.5 text-label">
          <Sparkles aria-hidden className="size-4 text-ai-text" />
          {t("ai.name")}
        </h3>
        <div className="flex flex-wrap gap-2">
          {AI_ACTIONS.map(({ key, icon: Icon }) => (
            <Tooltip key={key} content={t("tasksPage.aiSoon")}>
              <span>
                <Button size="sm" variant="secondary" disabled leadingIcon={<Icon />}>
                  {t(key)}
                </Button>
              </span>
            </Tooltip>
          ))}
        </div>
        <p className="text-caption text-foreground-muted">{t("tasksPage.aiSoon")}</p>
      </section>

      <section className="space-y-2">
        <h3 className="flex items-center gap-1.5 text-label">
          <History aria-hidden className="size-4" />
          {t("tasksPage.history")}
        </h3>
        {history.isPending ? (
          <Skeleton className="h-16" />
        ) : (history.data ?? []).length === 0 ? (
          <p className="text-small text-foreground-muted">{t("tasksPage.noHistory")}</p>
        ) : (
          <ol className="space-y-2 border-l border-border pl-4">
            {history.data!.slice(0, 20).map((h) => (
              <li key={h.id} className="text-small">
                <span className="font-medium">{t(`tasksPage.historyActions.${h.action}`)}</span>
                <span className="text-foreground-muted">
                  {" · "}
                  {t(`tasksPage.actors.${h.actor}`)} · {f.date(h.created_at, "short")} {f.time(h.created_at)}
                </span>
                {h.changed_fields.length ? <p className="text-caption text-foreground-muted">{h.changed_fields.join(", ")}</p> : null}
              </li>
            ))}
          </ol>
        )}
      </section>

      <TaskFormDialog open={editOpen} onOpenChange={setEditOpen} task={task} />
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={t("tasks.confirmDelete.title")}
        description={t("tasks.confirmDelete.description", { title: task.title })}
        confirmLabel={t("common.actions.delete")}
        cancelLabel={t("common.actions.cancel")}
        destructive
        onConfirm={async () => {
          if (await actions.remove(task)) onDeleted?.();
        }}
      />
    </article>
  );
}
