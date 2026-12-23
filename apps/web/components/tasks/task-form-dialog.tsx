"use client";

import { NaturalLanguageBar, type NaturalParseResult } from "./natural-language-bar";
import { createTask, updateTask, type TaskRow } from "@syllo/database";
import { TASK_TYPES, type TaskType } from "@syllo/types";
import {
  Button,
  DateInput,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
  SegmentedControl,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SubjectDot,
  Textarea,
  TimeInput,
  useToast,
} from "@syllo/ui";
import { useState } from "react";
import { useRegion } from "@/components/app-session";
import { errorKey, useInvalidate, useSubjects } from "@/lib/data/queries";
import { useSupabase } from "@/lib/data/supabase-browser";
import { useT } from "@/lib/i18n/client";
import { hexToColorKey } from "@/lib/subjects/appearance";
import { localIsoDate } from "@/lib/time";

const NONE = "__none__";

export interface TaskFormValues {
  title: string;
  subjectId: string;
  taskType: TaskType;
  customLabel: string;
  dueDate: string;
  dueTime: string;
  estimatedMinutes: string;
  difficulty: string;
  importance: string;
  description: string;
  notes: string;
}

function fromTask(task: TaskRow | null, defaults: Partial<TaskFormValues>): TaskFormValues {
  return {
    title: task?.title ?? defaults.title ?? "",
    subjectId: task?.subject_id ?? defaults.subjectId ?? NONE,
    taskType: (task?.task_type ?? defaults.taskType ?? "homework") as TaskType,
    customLabel: task?.custom_type_label ?? "",
    dueDate: task?.due_date ?? defaults.dueDate ?? "",
    dueTime: task?.due_time?.slice(0, 5) ?? defaults.dueTime ?? "",
    estimatedMinutes: task?.estimated_minutes != null ? String(task.estimated_minutes) : (defaults.estimatedMinutes ?? ""),
    difficulty: task?.difficulty != null ? String(task.difficulty) : "",
    importance: task?.importance != null ? String(task.importance) : "",
    description: task?.description ?? defaults.description ?? "",
    notes: task?.notes ?? defaults.notes ?? "",
  };
}

interface TaskFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Edit mode when set. */
  task?: TaskRow | null;
  defaults?: Partial<TaskFormValues>;
  onSaved?: (task: TaskRow) => void;
}

export function TaskFormDialog(props: TaskFormDialogProps) {
  const t = useT();
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent size="lg" closeLabel={t("common.actions.close")}>
        {/* Radix unmounts closed content, so the form state is fresh on every opening. */}
        {props.open ? <TaskFormBody {...props} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function TaskFormBody({ onOpenChange, task = null, defaults = {}, onSaved }: TaskFormDialogProps) {
  const t = useT();
  const db = useSupabase();
  const invalidate = useInvalidate();
  const { toast } = useToast();
  const { timeZone } = useRegion();
  const subjects = useSubjects();
  const [values, setValues] = useState<TaskFormValues>(() => fromTask(task, defaults));
  const [errors, setErrors] = useState<Partial<Record<keyof TaskFormValues, string>>>({});
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  // One idempotency key per dialog opening: double-submits and retries create one task.
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [parsed, setParsed] = useState<NaturalParseResult | null>(null);
  const flagged = (field: string) => (parsed && (parsed.uncertain.includes(field) || parsed.missing.includes(field)) ? t("quickAddWeb.check") : undefined);

  const set = <K extends keyof TaskFormValues>(key: K, value: TaskFormValues[K]) => setValues((v) => ({ ...v, [key]: value }));

  const validate = () => {
    const e: typeof errors = {};
    if (!values.title.trim()) e.title = t("errors.invalid.required");
    else if (values.title.trim().length > 300) e.title = t("errors.invalid.tooLong", { max: 300 });
    if (values.dueTime && !values.dueDate) e.dueDate = t("tasksPage.form.timeNeedsDate");
    if (values.estimatedMinutes && !(Number(values.estimatedMinutes) >= 0 && Number(values.estimatedMinutes) <= 10080)) {
      e.estimatedMinutes = t("errors.invalid.outOfRange", { min: 0, max: 10080 });
    }
    if (values.taskType === "custom" && values.customLabel.length > 60) e.customLabel = t("errors.invalid.tooLong", { max: 60 });
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const submit = async () => {
    if (!validate()) return;
    setSaving(true);
    setFormError(null);
    const payload = {
      title: values.title.trim(),
      subject_id: values.subjectId === NONE ? null : values.subjectId,
      task_type: values.taskType,
      custom_type_label: values.taskType === "custom" && values.customLabel.trim() ? values.customLabel.trim() : null,
      due_date: values.dueDate || null,
      due_time: values.dueDate && values.dueTime ? values.dueTime : null,
      estimated_minutes: values.estimatedMinutes ? Math.round(Number(values.estimatedMinutes)) : null,
      difficulty: values.difficulty ? Number(values.difficulty) : null,
      importance: values.importance ? Number(values.importance) : null,
      description: values.description.trim() || null,
      notes: values.notes.trim() || null,
    };
    try {
      const saved = task
        ? await updateTask(db, task.id, payload, { expectedVersion: task.version })
        : await createTask(db, { ...payload, source: parsed ? "natural_language" : "manual", ...(parsed ? { original_instructions: parsed.original } : {}), idempotency_key: idempotencyKey });
      await invalidate("tasks", "task", "calendar");
      toast({ title: task ? t("tasks.toasts.updated") : t("tasks.toasts.created"), variant: "success" });
      onSaved?.(saved);
      onOpenChange(false);
    } catch (err) {
      setFormError(t(errorKey(err)));
    } finally {
      setSaving(false);
    }
  };

  const today = localIsoDate(new Date(), timeZone);
  const scale = ["1", "2", "3", "4", "5"] as const;

  return (
    <>
        <DialogHeader>
          <DialogTitle>{task ? t("tasks.actions.edit") : t("tasks.actions.add")}</DialogTitle>
          <DialogDescription>{t("tasksPage.form.description")}</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          {!task ? (
            <NaturalLanguageBar
              onParsed={(r) => {
                setParsed(r);
                setValues((v) => ({ ...v, ...r.values, subjectId: r.values.subjectId ?? v.subjectId }));
              }}
            />
          ) : null}
          <Field label={t("tasks.fields.title")} error={errors.title} hint={flagged("title")} required>
            <Input
              autoFocus
              value={values.title}
              maxLength={300}
              placeholder={t("tasks.fields.titlePlaceholder")}
              onChange={(e) => set("title", e.target.value)}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("tasks.fields.subject")} hint={flagged("subject")}>
              <Select value={values.subjectId} onValueChange={(v) => set("subjectId", v)}>
                <SelectTrigger aria-label={t("tasks.fields.subject")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>{t("tasks.fields.noSubject")}</SelectItem>
                  {(subjects.data ?? []).map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      <span className="flex items-center gap-2">
                        <SubjectDot color={hexToColorKey(s.color, s.name)} />
                        {s.name}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label={t("tasks.fields.type")}>
              <Select value={values.taskType} onValueChange={(v) => set("taskType", v as TaskType)}>
                <SelectTrigger aria-label={t("tasks.fields.type")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TASK_TYPES.map((type) => (
                    <SelectItem key={type} value={type}>
                      {t(`tasks.types.${type}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>
          {values.taskType === "custom" ? (
            <Field label={t("tasksPage.form.customLabel")} error={errors.customLabel}>
              <Input value={values.customLabel} maxLength={60} onChange={(e) => set("customLabel", e.target.value)} />
            </Field>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label={t("tasks.fields.dueDate")} error={errors.dueDate} hint={flagged("dueDate")}>
              <DateInput value={values.dueDate} min={task ? undefined : today} onValueChange={(v) => set("dueDate", v)} />
            </Field>
            <Field label={t("tasks.fields.dueTime")} hint={t("common.states.optional")}>
              <TimeInput value={values.dueTime} onValueChange={(v) => set("dueTime", v)} />
            </Field>
            <Field label={t("tasks.fields.estimatedDuration")} hint={t("tasksPage.form.minutesHint")} error={errors.estimatedMinutes}>
              <Input
                inputMode="numeric"
                value={values.estimatedMinutes}
                placeholder="45"
                onChange={(e) => set("estimatedMinutes", e.target.value.replace(/\D/g, "").slice(0, 5))}
              />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <p className="text-label text-foreground">{t("tasks.fields.difficulty")}</p>
              <SegmentedControl
                aria-label={t("tasks.fields.difficulty")}
                size="sm"
                fullWidth
                value={values.difficulty || "0"}
                onValueChange={(v) => set("difficulty", v === "0" ? "" : v)}
                options={[{ value: "0", label: "—", ariaLabel: t("common.states.notSet") }, ...scale.map((n) => ({ value: n, label: n, ariaLabel: t(`tasks.difficulty.${n}`) }))]}
              />
            </div>
            <div className="space-y-1.5">
              <p className="text-label text-foreground">{t("tasks.fields.importance")}</p>
              <SegmentedControl
                aria-label={t("tasks.fields.importance")}
                size="sm"
                fullWidth
                value={values.importance || "0"}
                onValueChange={(v) => set("importance", v === "0" ? "" : v)}
                options={[{ value: "0", label: "—", ariaLabel: t("common.states.notSet") }, ...scale.map((n) => ({ value: n, label: n }))]}
              />
            </div>
          </div>
          <Field label={t("tasksPage.form.details")} hint={t("common.states.optional")}>
            <Textarea rows={3} value={values.description} onChange={(e) => set("description", e.target.value)} />
          </Field>
          <Field label={t("tasks.fields.notes")} hint={t("common.states.optional")}>
            <Textarea rows={2} value={values.notes} onChange={(e) => set("notes", e.target.value)} />
          </Field>
          {formError ? (
            <p role="alert" className="text-small text-urgent-text">
              {formError}
            </p>
          ) : null}
          <DialogFooter>
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              {t("common.actions.cancel")}
            </Button>
            <Button type="submit" loading={saving} loadingText={t("common.states.saving")}>
              {task ? t("common.actions.saveChanges") : t("tasks.actions.add")}
            </Button>
          </DialogFooter>
        </form>
    </>
  );
}
