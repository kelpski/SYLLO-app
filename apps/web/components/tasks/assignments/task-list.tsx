"use client";

import type { SubjectRow, TaskRow } from "@syllo/database";
import { ClipboardList, Plus } from "lucide-react";
import type { RefObject } from "react";
import { Button, Card, Checkbox, EmptyState, ErrorState, Skeleton, SubjectDot } from "@syllo/ui";
import { errorKey } from "@/lib/data/queries";
import { useFormat } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { hexToColorKey } from "@/lib/subjects/appearance";
import type { GroupBy, groupTasks } from "@/lib/tasks/filters";
import type { useTaskActions } from "@/lib/tasks/use-task-actions";
import { TaskRowItem } from "../task-row";

type TaskGroup = ReturnType<typeof groupTasks>[number];

/** The grouped, selectable task list with its loading, error and empty states. */
export function TaskList({
  status,
  error,
  onRetry,
  groups,
  flat,
  groupBy,
  emptyTitle,
  filtered,
  onClearFilters,
  onAdd,
  subjectById,
  today,
  selected,
  setSelected,
  toggleSelect,
  focusIndex,
  setFocusIndex,
  rowRefs,
  openTask,
  actions,
}: {
  status: "pending" | "error" | "success";
  error: unknown;
  onRetry: () => void;
  groups: TaskGroup[];
  flat: TaskRow[];
  groupBy: GroupBy;
  emptyTitle: string;
  filtered: boolean;
  onClearFilters: () => void;
  onAdd: () => void;
  subjectById: Map<string, SubjectRow>;
  today: string;
  selected: Set<string>;
  setSelected: (ids: Set<string>) => void;
  toggleSelect: (id: string) => void;
  focusIndex: number;
  setFocusIndex: (i: number) => void;
  rowRefs: RefObject<Map<string, HTMLLIElement>>;
  openTask: (id: string) => void;
  actions: ReturnType<typeof useTaskActions>;
}) {
  const t = useT();
  const f = useFormat();
  const allSelected = flat.length > 0 && flat.every((task) => selected.has(task.id));

  return (
    <Card className="p-2">
      {status === "pending" ? (
        <div className="space-y-2 p-2" aria-busy>
          {Array.from({ length: 6 }, (_, n) => (
            <Skeleton key={`skeleton-${n}`} className="h-14 rounded-[12px]" />
          ))}
        </div>
      ) : status === "error" ? (
        <ErrorState title={t("errors.server.title")} description={t(errorKey(error))} onRetry={onRetry} retryLabel={t("common.actions.retry")} />
      ) : flat.length === 0 ? (
        <EmptyState
          icon={<ClipboardList />}
          title={emptyTitle}
          description={filtered ? t("tasksPage.clearFiltersHint") : t("tasksPage.emptyHint")}
          actions={
            filtered ? (
              <Button variant="outline" onClick={onClearFilters}>
                {t("tasksPage.clearFilters")}
              </Button>
            ) : (
              <Button leadingIcon={<Plus />} onClick={onAdd}>
                {t("tasks.actions.add")}
              </Button>
            )
          }
        />
      ) : (
        <>
          <div className="flex items-center gap-3 px-3 py-2 text-caption text-foreground-muted">
            <Checkbox
              checked={allSelected ? true : selected.size ? "indeterminate" : false}
              aria-label={t("common.actions.selectAll")}
              onCheckedChange={(c) => setSelected(c === true ? new Set(flat.map((task) => task.id)) : new Set())}
            />
            <span>{t("common.count.tasks", { count: flat.length })}</span>
          </div>
          {groups.map((group) => (
            <div key={group.id} className="pb-2">
              {groupBy !== "none" ? (
                <h2 className="flex items-center gap-2 px-3 pb-1 pt-3 text-overline uppercase text-foreground-muted">
                  {group.color ? <SubjectDot color={hexToColorKey(group.color)} /> : null}
                  {"text" in group.label
                    ? group.label.text
                    : group.label.key === "tasksPage.dueOnDate"
                      ? f.dateOnly(String(group.label.params?.date), "weekdayDayMonth")
                      : t(group.label.key, group.label.params)}
                  <span className="font-normal normal-case">· {group.tasks.length}</span>
                </h2>
              ) : null}
              <ul className="space-y-0.5">
                {group.tasks.map((task) => {
                  const index = flat.indexOf(task);
                  return (
                    <TaskRowItem
                      key={task.id}
                      ref={(el) => {
                        if (el) rowRefs.current.set(task.id, el);
                        else rowRefs.current.delete(task.id);
                      }}
                      task={task}
                      subject={task.subject_id ? subjectById.get(task.subject_id) : undefined}
                      today={today}
                      selected={selected.has(task.id)}
                      focused={index === focusIndex}
                      selectionMode={selected.size > 0}
                      onToggleSelect={() => toggleSelect(task.id)}
                      onOpen={() => {
                        setFocusIndex(index);
                        openTask(task.id);
                      }}
                      onToggleComplete={(c) => void (c ? actions.complete(task) : actions.reopen(task))}
                    />
                  );
                })}
              </ul>
            </div>
          ))}
        </>
      )}
    </Card>
  );
}
