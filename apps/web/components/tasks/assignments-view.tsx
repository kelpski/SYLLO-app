"use client";

import type { SubjectRow, TaskRow, TaskView } from "@syllo/database";
import { PRIORITY_LEVELS, TASK_TYPES, type PriorityLevel, type TaskType } from "@syllo/types";
import {
  Archive,
  CalendarDays,
  CalendarRange,
  CheckCheck,
  ClipboardList,
  Filter,
  FolderInput,
  Keyboard,
  Layers,
  ListChecks,
  Plus,
  Search,
  Shapes,
  Signal,
  Sun,
  Sunrise,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Badge,
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  DateInput,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  ErrorState,
  Input,
  Kbd,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Sheet,
  SheetContent,
  SheetTitle,
  Skeleton,
  SubjectDot,
  Switch,
  cn,
} from "@syllo/ui";
import { PageHeader } from "@/components/page-header";
import { useRegion } from "@/components/app-session";
import { isTypingTarget, useQuickAdd } from "@/components/shell/quick-add";
import { errorKey, useSubjects, useTasks } from "@/lib/data/queries";
import { useFormat } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { hexToColorKey } from "@/lib/subjects/appearance";
import { countActiveFilters, EMPTY_FILTERS, filterTasks, groupTasks, type GroupBy, type TaskFilters } from "@/lib/tasks/filters";
import { useTaskActions } from "@/lib/tasks/use-task-actions";
import { localIsoDate } from "@/lib/time";
import { TaskDetail } from "./task-detail";
import { TaskRowItem } from "./task-row";

const EMPTY_SET: Set<string> = new Set();

type ViewId = TaskView | "bySubject" | "byPriority" | "byCategory";

const VIEWS: { id: ViewId; labelKey: string; icon: typeof Sun; base: TaskView; group?: GroupBy }[] = [
  { id: "today", labelKey: "tasks.views.today", icon: Sun, base: "today" },
  { id: "tomorrow", labelKey: "tasks.views.tomorrow", icon: Sunrise, base: "tomorrow" },
  { id: "upcoming", labelKey: "tasks.views.upcoming", icon: CalendarRange, base: "upcoming" },
  { id: "overdue", labelKey: "tasks.views.overdue", icon: TriangleAlert, base: "overdue" },
  { id: "week", labelKey: "tasks.views.thisWeek", icon: CalendarDays, base: "week" },
  { id: "all", labelKey: "tasks.views.all", icon: ListChecks, base: "all" },
  { id: "bySubject", labelKey: "tasks.views.bySubject", icon: Layers, base: "all", group: "subject" },
  { id: "byPriority", labelKey: "tasks.views.byPriority", icon: Signal, base: "all", group: "priority" },
  { id: "byCategory", labelKey: "tasks.views.byCategory", icon: Shapes, base: "all", group: "category" },
  { id: "completed", labelKey: "tasks.views.completed", icon: CheckCheck, base: "completed" },
  { id: "archived", labelKey: "tasks.views.archived", icon: Archive, base: "archived" },
];

const EMPTY_KEYS: Partial<Record<TaskView, string>> = {
  today: "tasks.empty.today",
  overdue: "tasks.empty.overdue",
  completed: "tasks.empty.completed",
  archived: "tasks.empty.archived",
  all: "tasks.empty.all",
};

type BulkAction = { kind: "complete" } | { kind: "archive" } | { kind: "delete" } | { kind: "subject"; subjectId: string | null; label: string } | { kind: "due"; date: string | null };

export function AssignmentsView() {
  const t = useT();
  const f = useFormat();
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

  // Keyboard shortcuts (ignored while typing or when a dialog is open).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "/" && !isTypingTarget(e.target)) {
        e.preventDefault();
        searchRef.current?.focus();
        return;
      }
      if (isTypingTarget(e.target) || document.querySelector("[role=dialog],[role=alertdialog]")) return;
      const focused = flat[focusIndex];
      switch (e.key) {
        case "j":
        case "ArrowDown":
          e.preventDefault();
          setFocusIndex((i) => Math.min(flat.length - 1, i + 1));
          break;
        case "k":
        case "ArrowUp":
          e.preventDefault();
          setFocusIndex((i) => Math.max(0, i - 1));
          break;
        case "x":
          if (focused) toggleSelect(focused.id);
          break;
        case "Enter":
        case "o":
        case "e":
          if (focused) setParam("task", focused.id);
          break;
        case "c":
          if (focused) void (focused.status === "completed" ? actions.reopen(focused) : actions.complete(focused));
          break;
        case "#":
        case "Delete":
          if (selected.size) setPending({ kind: "delete" });
          else if (focused) setDeleteOne(focused);
          break;
        case "Escape":
          setSelected(new Set());
          break;
        case "?":
          setShortcutsOpen(true);
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [actions, flat, focusIndex, selected.size, setParam, setSelected, toggleSelect]);

  useEffect(() => {
    const task = flat[focusIndex];
    if (task) rowRefs.current.get(task.id)?.scrollIntoView({ block: "nearest" });
  }, [focusIndex, flat]);

  const runBulk = async () => {
    if (!pending) return;
    const targets = selectedTasks;
    if (pending.kind === "complete") await actions.bulk(targets, "complete");
    else if (pending.kind === "archive") await actions.bulk(targets, "archive");
    else if (pending.kind === "delete") await actions.bulk(targets, "delete");
    else if (pending.kind === "subject") await actions.bulk(targets, { patch: { subject_id: pending.subjectId } });
    else await actions.bulk(targets, { patch: pending.date ? { due_date: pending.date } : { due_date: null, due_time: null } });
    setSelected(new Set());
    setPending(null);
  };

  const pendingText = () => {
    if (!pending) return "";
    const count = selectedTasks.length;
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

  const activeFilterCount = countActiveFilters(filters);
  const allSelected = flat.length > 0 && flat.every((task) => selected.has(task.id));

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
                {(["none", "date", "subject", "priority", "category"] as const).map((g) => (
                  <SelectItem key={g} value={g}>
                    {t(`tasksPage.groups.${g}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {selected.size > 0 ? (
            <div role="toolbar" aria-label={t("tasks.bulk.selected", { count: selected.size })} className="sticky top-20 z-20 flex flex-wrap items-center gap-2 rounded-[14px] border border-primary/30 bg-card p-2 shadow-elevated">
              <Badge variant="primary" size="md" className="ml-1">
                {t("tasks.bulk.selected", { count: selected.size })}
              </Badge>
              <Button size="sm" variant="ghost" leadingIcon={<CheckCheck />} onClick={() => setPending({ kind: "complete" })}>
                {t("tasks.bulk.complete")}
              </Button>
              <Button size="sm" variant="ghost" leadingIcon={<Archive />} onClick={() => setPending({ kind: "archive" })}>
                {t("common.actions.archive")}
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="sm" variant="ghost" leadingIcon={<FolderInput />}>
                    {t("tasks.actions.changeSubject")}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent>
                  <DropdownMenuItem onSelect={() => setPending({ kind: "subject", subjectId: null, label: t("tasks.fields.noSubject") })}>{t("tasks.fields.noSubject")}</DropdownMenuItem>
                  {subjects
                    .filter((s) => !s.archived_at)
                    .map((s) => (
                      <DropdownMenuItem key={s.id} onSelect={() => setPending({ kind: "subject", subjectId: s.id, label: s.name })}>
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
                    <Button size="sm" variant="ghost" onClick={() => setPending({ kind: "due", date: null })}>
                      {t("tasksPage.bulk.clearDue")}
                    </Button>
                    <Button size="sm" disabled={!bulkDate} onClick={() => setPending({ kind: "due", date: bulkDate })}>
                      {t("common.actions.apply")}
                    </Button>
                  </div>
                </PopoverContent>
              </Popover>
              <Button size="sm" variant="ghost" className="text-urgent-text" leadingIcon={<Trash2 />} onClick={() => setPending({ kind: "delete" })}>
                {t("common.actions.delete")}
              </Button>
              <Button size="sm" variant="ghost" className="ml-auto" leadingIcon={<X />} onClick={() => setSelected(new Set())}>
                {t("common.actions.clear")}
              </Button>
            </div>
          ) : null}

          <Card className="p-2">
            {tasksQuery.isPending ? (
              <div className="space-y-2 p-2" aria-busy>
                {Array.from({ length: 6 }, (_, n) => (
                  <Skeleton key={`skeleton-${n}`} className="h-14 rounded-[12px]" />
                ))}
              </div>
            ) : tasksQuery.isError ? (
              <ErrorState title={t("errors.server.title")} description={t(errorKey(tasksQuery.error))} onRetry={() => tasksQuery.refetch()} retryLabel={t("common.actions.retry")} />
            ) : flat.length === 0 ? (
              <EmptyState
                icon={<ClipboardList />}
                title={filters.query ? t("tasks.empty.search", { query: filters.query }) : t(EMPTY_KEYS[view.base] ?? "tasksPage.emptyView")}
                description={activeFilterCount || filters.query ? t("tasksPage.clearFiltersHint") : t("tasksPage.emptyHint")}
                actions={
                  activeFilterCount || filters.query ? (
                    <Button variant="outline" onClick={() => setFilters(EMPTY_FILTERS)}>
                      {t("tasksPage.clearFilters")}
                    </Button>
                  ) : (
                    <Button leadingIcon={<Plus />} onClick={() => quickAdd.open()}>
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
                              setParam("task", task.id);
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
        </section>
      </div>

      <Sheet open={Boolean(openTaskId)} onOpenChange={(o) => !o && setParam("task", null)}>
        <SheetContent side="right" className="w-full max-w-xl overflow-y-auto p-0 sm:max-w-xl">
          <SheetTitle className="sr-only">{t("tasksPage.detailTitle")}</SheetTitle>
          {openTaskId ? <TaskDetail taskId={openTaskId} onClose={() => setParam("task", null)} onDeleted={() => setParam("task", null)} /> : null}
        </SheetContent>
      </Sheet>

      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(o) => !o && setPending(null)}
        title={t("tasksPage.bulk.confirmTitle")}
        description={pendingText()}
        confirmLabel={t("common.actions.confirm")}
        cancelLabel={t("common.actions.cancel")}
        destructive={pending?.kind === "delete"}
        onConfirm={runBulk}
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

function FilterPopover({ filters, onChange, subjects, count }: { filters: TaskFilters; onChange: (f: TaskFilters) => void; subjects: SubjectRow[]; count: number }) {
  const t = useT();
  const toggle = <T extends string>(list: T[], value: T) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" leadingIcon={<Filter />}>
          {t("common.actions.filter")}
          {count ? <Badge variant="primary">{count}</Badge> : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="max-h-[70vh] w-80 space-y-4 overflow-y-auto">
        <fieldset className="space-y-2">
          <legend className="text-label">{t("tasks.fields.subject")}</legend>
          {subjects.length === 0 ? <p className="text-small text-foreground-muted">{t("subjectsPage.emptyTitle")}</p> : null}
          {subjects.map((s) => (
            <label key={s.id} className="flex items-center gap-2 text-small">
              <Checkbox checked={filters.subjectIds.includes(s.id)} onCheckedChange={() => onChange({ ...filters, subjectIds: toggle(filters.subjectIds, s.id) })} />
              <SubjectDot color={hexToColorKey(s.color, s.name)} /> {s.name}
            </label>
          ))}
        </fieldset>
        <fieldset className="space-y-2">
          <legend className="text-label">{t("tasks.fields.priority")}</legend>
          <div className="flex flex-wrap gap-1.5">
            {PRIORITY_LEVELS.map((p: PriorityLevel) => (
              <Button key={p} size="sm" variant={filters.priorities.includes(p) ? "primary" : "outline"} aria-pressed={filters.priorities.includes(p)} onClick={() => onChange({ ...filters, priorities: toggle(filters.priorities, p) })}>
                {t(`priority.levels.${p}`)}
              </Button>
            ))}
          </div>
        </fieldset>
        <fieldset className="space-y-2">
          <legend className="text-label">{t("tasks.fields.type")}</legend>
          <div className="flex flex-wrap gap-1.5">
            {TASK_TYPES.map((type: TaskType) => (
              <Button key={type} size="sm" variant={filters.types.includes(type) ? "primary" : "outline"} aria-pressed={filters.types.includes(type)} onClick={() => onChange({ ...filters, types: toggle(filters.types, type) })}>
                {t(`tasks.types.${type}`)}
              </Button>
            ))}
          </div>
        </fieldset>
        <fieldset className="space-y-2">
          <legend className="text-label">{t("tasks.fields.dueDate")}</legend>
          <Select value={filters.due} onValueChange={(v) => onChange({ ...filters, due: v as TaskFilters["due"] })}>
            <SelectTrigger aria-label={t("tasks.fields.dueDate")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="any">{t("tasksPage.due.any")}</SelectItem>
              <SelectItem value="with">{t("tasksPage.due.with")}</SelectItem>
              <SelectItem value="without">{t("tasksPage.due.without")}</SelectItem>
            </SelectContent>
          </Select>
        </fieldset>
        <label className="flex items-center justify-between gap-2 text-small">
          {t("tasksPage.assessmentsOnly")}
          <Switch checked={filters.assessmentsOnly} onCheckedChange={(c) => onChange({ ...filters, assessmentsOnly: c })} />
        </label>
        <Button variant="ghost" size="sm" fullWidth onClick={() => onChange({ ...EMPTY_FILTERS, query: filters.query })}>
          {t("common.actions.reset")}
        </Button>
      </PopoverContent>
    </Popover>
  );
}

const SHORTCUTS: [string, string][] = [
  ["N", "tasksPage.shortcuts.new"],
  ["/", "tasksPage.shortcuts.search"],
  ["J / K", "tasksPage.shortcuts.move"],
  ["X", "tasksPage.shortcuts.select"],
  ["C", "tasksPage.shortcuts.complete"],
  ["Enter", "tasksPage.shortcuts.open"],
  ["#", "tasksPage.shortcuts.delete"],
  ["Esc", "tasksPage.shortcuts.clear"],
  ["⌘K", "tasksPage.shortcuts.palette"],
];

function ShortcutsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const t = useT();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm" closeLabel={t("common.actions.close")}>
        <DialogHeader>
          <DialogTitle>{t("shellWeb.shortcutsTitle")}</DialogTitle>
        </DialogHeader>
        <dl className="space-y-2">
          {SHORTCUTS.map(([key, label]) => (
            <div key={key} className="flex items-center justify-between text-small">
              <dt>{t(label)}</dt>
              <dd>
                <Kbd>{key}</Kbd>
              </dd>
            </div>
          ))}
        </dl>
      </DialogContent>
    </Dialog>
  );
}
