"use client";

import type { TaskRow } from "@syllo/database";
import { Keyboard, Plus, Search } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useMemo, useRef, useState } from "react";
import { Button, ConfirmDialog, Input, Kbd, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Sheet, SheetContent, SheetTitle, cn } from "@syllo/ui";
import { PageHeader } from "@/components/page-header";
import { useRegion } from "@/components/app-session";
import { useQuickAdd } from "@/components/shell/quick-add";
import { useSubjects, useTasks } from "@/lib/data/queries";
import { useT } from "@/lib/i18n/client";
import { countActiveFilters, EMPTY_FILTERS, filterTasks, groupTasks, type GroupBy, type TaskFilters } from "@/lib/tasks/filters";
import { useTaskActions } from "@/lib/tasks/use-task-actions";
import { localIsoDate } from "@/lib/time";
import { BulkConfirmDialog, BulkToolbar } from "./assignments/bulk-actions";
import { FilterPopover } from "./assignments/filter-popover";
import { ShortcutsDialog } from "./assignments/shortcuts-dialog";
import { TaskList } from "./assignments/task-list";
import { useTaskShortcuts } from "./assignments/use-task-shortcuts";
import { EMPTY_KEYS, VIEWS, type BulkAction, type ViewId } from "./assignments/views";
import { TaskDetail } from "./task-detail";

const EMPTY_SET: Set<string> = new Set();
const GROUP_OPTIONS = ["none", "date", "subject", "priority", "category"] as const;

export function AssignmentsView() {
  const t = useT();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const quickAdd = useQuickAdd();
  const actions = useTaskActions();
  const { timeZone } = useRegion();
  const today = localIsoDate(new Date(), timeZone);

  const viewId = (VIEWS.find((v) => v.id === params.get("view"))?.id ?? "all") as ViewId;
  const view = VIEWS.find((v) => v.id === viewId)!;
  const openTaskId = params.get("task");
  const subjectParam = params.get("subject");

  const defaultGroup: GroupBy = view.group ?? (view.base === "upcoming" || view.base === "week" || view.base === "all" ? "date" : "none");
  const [filters, setFilters] = useState<TaskFilters>(() => ({ ...EMPTY_FILTERS, subjectIds: subjectParam ? [subjectParam] : [] }));
  const [groupOverride, setGroupOverride] = useState<{ view: ViewId; value: GroupBy } | null>(null);
  const groupBy = groupOverride?.view === viewId ? groupOverride.value : defaultGroup;
  const setGroupBy = (value: GroupBy) => setGroupOverride({ view: viewId, value });
  const [selection, setSelection] = useState<{ view: ViewId; ids: Set<string> }>({ view: viewId, ids: new Set() });
  // Selection never carries over to another view.
  const selected = selection.view === viewId ? selection.ids : EMPTY_SET;
  const setSelected = useCallback((next: Set<string> | ((s: Set<string>) => Set<string>)) => setSelection((cur) => ({ view: viewId, ids: typeof next === "function" ? next(cur.view === viewId ? cur.ids : new Set()) : next })), [viewId]);
  // Adopt ?subject= when it changes (e.g. picked in the command palette).
  const [seenSubjectParam, setSeenSubjectParam] = useState(subjectParam);
  if (seenSubjectParam !== subjectParam) {
    setSeenSubjectParam(subjectParam);
    if (subjectParam) setFilters((fl) => ({ ...fl, subjectIds: [subjectParam] }));
  }
  const [focusIndex, setFocusIndex] = useState(-1);
  const [pending, setPending] = useState<BulkAction | null>(null);
  const [bulkDate, setBulkDate] = useState("");
  const [deleteOne, setDeleteOne] = useState<TaskRow | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const rowRefs = useRef(new Map<string, HTMLLIElement>());

  const tasksQuery = useTasks(view.base);
  const subjectsQuery = useSubjects(true);
  const subjects = useMemo(() => subjectsQuery.data ?? [], [subjectsQuery.data]);
  const subjectById = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);
  const visible = useMemo(() => filterTasks(tasksQuery.data ?? [], filters, subjects, today), [tasksQuery.data, filters, subjects, today]);
  const groups = groupTasks(visible, groupBy, { today, subjects });
  const flat = groups.flatMap((g) => g.tasks);
  const selectedTasks = flat.filter((task) => selected.has(task.id));

  const setParam = useCallback(
    (key: string, value: string | null) => {
      const next = new URLSearchParams(params.toString());
      if (value === null) next.delete(key);
      else next.set(key, value);
      router.replace(`${pathname}?${next.toString()}`, { scroll: false });
    },
    [params, pathname, router],
  );
  const openTask = useCallback((id: string) => setParam("task", id), [setParam]);
  const clearSelection = useCallback(() => setSelected(new Set()), [setSelected]);

  const toggleSelect = useCallback(
    (id: string) =>
      setSelected((s) => {
        const n = new Set(s);
        if (n.has(id)) n.delete(id);
        else n.add(id);
        return n;
      }),
    [setSelected],
  );

  useTaskShortcuts({
    flat,
    focusIndex,
    setFocusIndex,
    selectedCount: selected.size,
    actions,
    searchRef,
    rowRefs,
    toggleSelect,
    clearSelection,
    openTask,
    requestBulkDelete: () => setPending({ kind: "delete" }),
    requestDelete: setDeleteOne,
    openShortcuts: () => setShortcutsOpen(true),
  });

  const activeFilterCount = countActiveFilters(filters);
  const filtered = Boolean(activeFilterCount || filters.query);

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        title={t("nav.assignments")}
        description={t("tasksPage.subtitle")}
        actions={
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" leadingIcon={<Keyboard />} onClick={() => setShortcutsOpen(true)}>
              {t("shellWeb.shortcutsTitle")}
            </Button>
            <Button leadingIcon={<Plus />} onClick={() => quickAdd.open(viewId === "today" ? { dueDate: today } : filters.subjectIds.length === 1 ? { subjectId: filters.subjectIds[0] } : {})}>
              {t("tasks.actions.add")}
            </Button>
          </div>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
        <nav aria-label={t("tasksPage.viewsLabel")} className="flex gap-1 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible">
          {VIEWS.map((v) => {
            const Icon = v.icon;
            const active = v.id === viewId;
            return (
              <button
                key={v.id}
                type="button"
                aria-current={active ? "page" : undefined}
                onClick={() => setParam("view", v.id)}
                className={cn(
                  "flex h-9 shrink-0 items-center gap-2.5 rounded-[10px] px-3 text-small font-medium whitespace-nowrap transition-colors",
                  active ? "bg-primary-soft text-primary-text" : "text-foreground-secondary hover:bg-hover hover:text-foreground",
                )}
              >
                <Icon aria-hidden className="size-4" />
                {t(v.labelKey)}
              </button>
            );
          })}
        </nav>

        <section aria-label={t(view.labelKey)} className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="min-w-[220px] flex-1">
              <Input
                ref={searchRef}
                type="search"
                leadingIcon={<Search />}
                trailing={<Kbd>/</Kbd>}
                value={filters.query}
                aria-label={t("common.actions.search")}
                placeholder={t("tasksPage.searchPlaceholder")}
                onChange={(e) => setFilters((fl) => ({ ...fl, query: e.target.value }))}
              />
            </div>
            <FilterPopover filters={filters} onChange={setFilters} subjects={subjects.filter((s) => !s.archived_at)} count={activeFilterCount} />
            <Select value={groupBy} onValueChange={(v) => setGroupBy(v as GroupBy)}>
              <SelectTrigger className="w-auto min-w-44" aria-label={t("tasksPage.groupBy")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {GROUP_OPTIONS.map((g) => (
                  <SelectItem key={g} value={g}>
                    {t(`tasksPage.groups.${g}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {selected.size > 0 ? <BulkToolbar count={selected.size} subjects={subjects} bulkDate={bulkDate} setBulkDate={setBulkDate} onRequest={setPending} onClear={clearSelection} /> : null}

          <TaskList
            status={tasksQuery.isPending ? "pending" : tasksQuery.isError ? "error" : "success"}
            error={tasksQuery.error}
            onRetry={() => void tasksQuery.refetch()}
            groups={groups}
            flat={flat}
            groupBy={groupBy}
            emptyTitle={filters.query ? t("tasks.empty.search", { query: filters.query }) : t(EMPTY_KEYS[view.base] ?? "tasksPage.emptyView")}
            filtered={filtered}
            onClearFilters={() => setFilters(EMPTY_FILTERS)}
            onAdd={() => quickAdd.open()}
            subjectById={subjectById}
            today={today}
            selected={selected}
            setSelected={setSelected}
            toggleSelect={toggleSelect}
            focusIndex={focusIndex}
            setFocusIndex={setFocusIndex}
            rowRefs={rowRefs}
            openTask={openTask}
            actions={actions}
          />
        </section>
      </div>

      <Sheet open={Boolean(openTaskId)} onOpenChange={(o) => !o && setParam("task", null)}>
        <SheetContent side="right" className="w-full max-w-xl overflow-y-auto p-0 sm:max-w-xl">
          <SheetTitle className="sr-only">{t("tasksPage.detailTitle")}</SheetTitle>
          {openTaskId ? <TaskDetail taskId={openTaskId} onClose={() => setParam("task", null)} onDeleted={() => setParam("task", null)} /> : null}
        </SheetContent>
      </Sheet>

      <BulkConfirmDialog
        pending={pending}
        targets={selectedTasks}
        actions={actions}
        onCancel={() => setPending(null)}
        onDone={() => {
          setSelected(new Set());
          setPending(null);
        }}
      />
      <ConfirmDialog
        open={deleteOne !== null}
        onOpenChange={(o) => !o && setDeleteOne(null)}
        title={t("tasks.confirmDelete.title")}
        description={deleteOne ? t("tasks.confirmDelete.description", { title: deleteOne.title }) : undefined}
        confirmLabel={t("common.actions.delete")}
        cancelLabel={t("common.actions.cancel")}
        destructive
        onConfirm={async () => {
          if (deleteOne) await actions.remove(deleteOne);
          setDeleteOne(null);
        }}
      />
      <ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
    </div>
  );
}
