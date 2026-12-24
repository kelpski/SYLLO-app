"use client";

import type { SubjectRow, TaskRow } from "@syllo/database";
import { ASSESSMENT_TASK_TYPES, type TaskType } from "@syllo/types";
import { CalendarClock, Clock, GraduationCap } from "lucide-react";
import { AnimatedCheck, Badge, Checkbox, PriorityBadge, SubjectChip, cn } from "@syllo/ui";
import { forwardRef } from "react";
import { useFormat } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { hexToColorKey } from "@/lib/subjects/appearance";
import { effectivePriority } from "@/lib/tasks/filters";
import { isTaskOverdue } from "@syllo/database";
import type { IsoDate } from "@/lib/time";

export interface TaskRowProps {
  task: TaskRow;
  subject: SubjectRow | undefined;
  today: IsoDate;
  selected: boolean;
  focused: boolean;
  selectionMode: boolean;
  onToggleSelect: () => void;
  onOpen: () => void;
  onToggleComplete: (done: boolean) => void;
}

export const TaskRowItem = forwardRef<HTMLLIElement, TaskRowProps>(function TaskRowItem(
  { task, subject, today, selected, focused, selectionMode, onToggleSelect, onOpen, onToggleComplete },
  ref,
) {
  const t = useT();
  const f = useFormat();
  const done = task.status === "completed";
  const overdue = isTaskOverdue(task, today);
  const priority = effectivePriority(task, today);
  const color = subject ? hexToColorKey(subject.color, subject.name) : null;
  const isAssessment = ASSESSMENT_TASK_TYPES.includes(task.task_type as TaskType);

  return (
    <li
      ref={ref}
      data-focused={focused || undefined}
      className={cn(
        "group relative flex items-center gap-3 rounded-[14px] border px-3 py-3 transition-colors",
        selected ? "border-primary/40 bg-primary-soft/60" : "border-transparent hover:bg-hover",
        focused && !selected && "border-border-strong bg-hover",
      )}
    >
      <div className={cn("flex w-5 justify-center", !selectionMode && "opacity-0 group-hover:opacity-100 focus-within:opacity-100")}>
        <Checkbox checked={selected} onCheckedChange={onToggleSelect} aria-label={t("tasksPage.select", { title: task.title })} />
      </div>
      <AnimatedCheck
        checked={done}
        onCheckedChange={onToggleComplete}
        label={t(done ? "common.a11y.markIncomplete" : "common.a11y.markComplete", { title: task.title })}
        color={color ? `var(--color-subject-${color})` : undefined}
        disabled={task.status === "archived"}
      />
      <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 flex-col items-start gap-1 rounded-[8px] text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background">
        <span className={cn("w-full truncate text-body font-medium", done && "text-foreground-muted line-through decoration-foreground-disabled")}>{task.title}</span>
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-foreground-muted">
          {subject && color ? <SubjectChip name={subject.name} color={color} /> : null}
          <span className="inline-flex items-center gap-1">
            {isAssessment ? <GraduationCap aria-hidden className="size-3.5" /> : null}
            {task.custom_type_label ?? t(`tasks.types.${task.task_type}`)}
          </span>
          {task.estimated_minutes ? (
            <span className="inline-flex items-center gap-1">
              <Clock aria-hidden className="size-3.5" />
              {f.duration(task.estimated_minutes)}
            </span>
          ) : null}
          {task.progress_percent > 0 && !done ? <span>{t("common.a11y.progress", { percent: `${task.progress_percent}%` })}</span> : null}
        </span>
      </button>
      <span className="ml-auto flex shrink-0 items-center gap-2">
        {priority && !done ? <PriorityBadge level={priority} label={t(`priority.levels.${priority}`)} variant="dot" className="hidden md:inline-flex" /> : null}
        {task.due_date ? (
          <Badge variant={overdue ? "urgent" : task.due_date === today ? "warning" : "neutral"}>
            <CalendarClock aria-hidden />
            {overdue ? t("tasks.statuses.overdue") + " · " : ""}
            {f.dueLabel(task.due_date, today)}
            {task.due_time ? ` ${task.due_time.slice(0, 5)}` : ""}
          </Badge>
        ) : null}
      </span>
      {focused ? <span className="sr-only">{t("common.a11y.selected")}</span> : null}
    </li>
  );
});
