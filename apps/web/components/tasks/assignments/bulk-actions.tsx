"use client";

import type { SubjectRow, TaskRow } from "@syllo/database";
import { Archive, CalendarDays, CheckCheck, FolderInput, Trash2, X } from "lucide-react";
import {
  Badge,
  Button,
  ConfirmDialog,
  DateInput,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Popover,
  PopoverContent,
  PopoverTrigger,
  SubjectDot,
} from "@syllo/ui";
import { useFormat } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { hexToColorKey } from "@/lib/subjects/appearance";
import type { useTaskActions } from "@/lib/tasks/use-task-actions";
import type { BulkAction } from "./views";

/** Sticky toolbar shown while tasks are selected; every action is confirmed before it runs. */
export function BulkToolbar({
  count,
  subjects,
  bulkDate,
  setBulkDate,
  onRequest,
  onClear,
}: {
  count: number;
  subjects: SubjectRow[];
  bulkDate: string;
  setBulkDate: (date: string) => void;
  onRequest: (action: BulkAction) => void;
  onClear: () => void;
}) {
  const t = useT();
  return (
    <div role="toolbar" aria-label={t("tasks.bulk.selected", { count })} className="sticky top-20 z-20 flex flex-wrap items-center gap-2 rounded-[14px] border border-primary/30 bg-card p-2 shadow-elevated">
      <Badge variant="primary" size="md" className="ml-1">
        {t("tasks.bulk.selected", { count })}
      </Badge>
      <Button size="sm" variant="ghost" leadingIcon={<CheckCheck />} onClick={() => onRequest({ kind: "complete" })}>
        {t("tasks.bulk.complete")}
      </Button>
      <Button size="sm" variant="ghost" leadingIcon={<Archive />} onClick={() => onRequest({ kind: "archive" })}>
        {t("common.actions.archive")}
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="sm" variant="ghost" leadingIcon={<FolderInput />}>
            {t("tasks.actions.changeSubject")}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem onSelect={() => onRequest({ kind: "subject", subjectId: null, label: t("tasks.fields.noSubject") })}>{t("tasks.fields.noSubject")}</DropdownMenuItem>
          {subjects
            .filter((s) => !s.archived_at)
            .map((s) => (
              <DropdownMenuItem key={s.id} onSelect={() => onRequest({ kind: "subject", subjectId: s.id, label: s.name })}>
                <SubjectDot color={hexToColorKey(s.color, s.name)} /> {s.name}
              </DropdownMenuItem>
            ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <Popover>
        <PopoverTrigger asChild>
          <Button size="sm" variant="ghost" leadingIcon={<CalendarDays />}>
            {t("tasks.actions.changeDueDate")}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-72 space-y-3">
          <DateInput value={bulkDate} onValueChange={setBulkDate} aria-label={t("tasks.fields.dueDate")} />
          <div className="flex justify-between gap-2">
            <Button size="sm" variant="ghost" onClick={() => onRequest({ kind: "due", date: null })}>
              {t("tasksPage.bulk.clearDue")}
            </Button>
            <Button size="sm" disabled={!bulkDate} onClick={() => onRequest({ kind: "due", date: bulkDate })}>
              {t("common.actions.apply")}
            </Button>
          </div>
        </PopoverContent>
      </Popover>
      <Button size="sm" variant="ghost" className="text-urgent-text" leadingIcon={<Trash2 />} onClick={() => onRequest({ kind: "delete" })}>
        {t("common.actions.delete")}
      </Button>
      <Button size="sm" variant="ghost" className="ml-auto" leadingIcon={<X />} onClick={onClear}>
        {t("common.actions.clear")}
      </Button>
    </div>
  );
}

export function BulkConfirmDialog({
  pending,
  targets,
  actions,
  onCancel,
  onDone,
}: {
  pending: BulkAction | null;
  targets: TaskRow[];
  actions: ReturnType<typeof useTaskActions>;
  onCancel: () => void;
  onDone: () => void;
}) {
  const t = useT();
  const f = useFormat();

  const run = async () => {
    if (!pending) return;
    if (pending.kind === "complete") await actions.bulk(targets, "complete");
    else if (pending.kind === "archive") await actions.bulk(targets, "archive");
    else if (pending.kind === "delete") await actions.bulk(targets, "delete");
    else if (pending.kind === "subject") await actions.bulk(targets, { patch: { subject_id: pending.subjectId } });
    else await actions.bulk(targets, { patch: pending.date ? { due_date: pending.date } : { due_date: null, due_time: null } });
    onDone();
  };

  const description = () => {
    if (!pending) return "";
    const count = targets.length;
    switch (pending.kind) {
      case "complete":
        return t("tasksPage.bulk.confirmComplete", { count });
      case "archive":
        return t("tasksPage.bulk.confirmArchive", { count });
      case "delete":
        return t("tasksPage.bulk.confirmDelete", { count });
      case "subject":
        return t("tasksPage.bulk.confirmMove", { count, subject: pending.label });
      case "due":
        return pending.date ? t("tasksPage.bulk.confirmDue", { count, date: f.dateOnly(pending.date, "weekdayDayMonth") }) : t("tasksPage.bulk.confirmClearDue", { count });
    }
  };

  return (
    <ConfirmDialog
      open={pending !== null}
      onOpenChange={(o) => !o && onCancel()}
      title={t("tasksPage.bulk.confirmTitle")}
      description={description()}
      confirmLabel={t("common.actions.confirm")}
      cancelLabel={t("common.actions.cancel")}
      destructive={pending?.kind === "delete"}
      onConfirm={run}
    />
  );
}
