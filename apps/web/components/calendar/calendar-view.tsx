"use client";

import { GeneratePlanButton } from "@/components/planning/proposal-dialog";
import { WorkloadChart, WorkloadOverview } from "@/components/planning/workload";
import { updateCalendarEvent, updateStudySession } from "@syllo/database";
import { AlertTriangle, BookOpen, CalendarClock, ChevronLeft, ChevronRight, Filter, Lock, Plus, Repeat } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import {
  Badge,
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  IconButton,
  Popover,
  PopoverContent,
  PopoverTrigger,
  SegmentedControl,
  Skeleton,
  SubjectDot,
  Tooltip,
  cn,
  useToast,
} from "@syllo/ui";
import { useRegion } from "@/components/app-session";
import { detectConflicts, layoutDay, type CalendarItem, type CalendarItemKind } from "@/lib/calendar/items";
import { CALENDAR_VIEWS, snapMinutes, stepAnchor, visibleRange, type CalendarViewMode } from "@/lib/calendar/range";
import { errorKey, useCalendarItems, useInvalidate, useSubjects } from "@/lib/data/queries";
import { useSupabase } from "@/lib/data/supabase-browser";
import { useFormat } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { hexToColorKey } from "@/lib/subjects/appearance";
import { isoWeekday, localIsoDate, minutesIntoDay, minutesToTime, zonedTimeToInstant, type IsoDate } from "@/lib/time";
import { useNow } from "@/lib/use-now";
import { EventDialog, type EventTarget } from "./event-dialog";

const HOUR_PX = 56;
const PX_PER_MIN = HOUR_PX / 60;
const DAY_START_MIN = 0;

const KIND_FILTERS: CalendarItemKind[] = ["lesson", "event", "recurring", "session", "deadline"];

function itemStyle(item: CalendarItem) {
  const key = item.color ? hexToColorKey(item.color) : "slate";
  return {
    backgroundColor: `var(--color-subject-${key}-soft)`,
    color: `var(--color-subject-${key}-text)`,
    borderColor: `var(--color-subject-${key}-border)`,
    "--accent": `var(--color-subject-${key})`,
  } as React.CSSProperties;
}

interface DragState {
  item: CalendarItem;
  mode: "move" | "resize";
  originY: number;
  originDate: IsoDate;
  deltaMin: number;
  date: IsoDate;
}

export function CalendarView() {
  const t = useT();
  const f = useFormat();
  const db = useSupabase();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const invalidate = useInvalidate();
  const { toast } = useToast();
  const { timeZone, weekStart } = useRegion();
  const today = localIsoDate(new Date(), timeZone);

  const view = (CALENDAR_VIEWS as readonly string[]).includes(params.get("view") ?? "") ? (params.get("view") as CalendarViewMode) : "week";
  const anchor = /^\d{4}-\d{2}-\d{2}$/.test(params.get("date") ?? "") ? params.get("date")! : today;
  const range = useMemo(() => visibleRange(view, anchor, weekStart), [view, anchor, weekStart]);
  const query = useCalendarItems(range.from, range.to);
  const subjects = useSubjects();

  const [hiddenKinds, setHiddenKinds] = useState<Set<CalendarItemKind>>(new Set());
  const [hiddenSubjects, setHiddenSubjects] = useState<Set<string>>(new Set());
  const [dialog, setDialog] = useState<EventTarget | null>(null);
  const [details, setDetails] = useState<CalendarItem | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [confirmMove, setConfirmMove] = useState<{ item: CalendarItem; start: Date; end: Date } | null>(null);
  const now = useNow();
  const scroller = useRef<HTMLDivElement>(null);
  // `?new=event` (from the top bar / palette) opens the create dialog until it is closed.
  const wantsNew = params.get("new") === "event";
  const activeDialog: EventTarget | null = dialog ?? (wantsNew ? { mode: "create", date: anchor } : null);
  const closeDialog = () => {
    setDialog(null);
    if (wantsNew) {
      const next = new URLSearchParams(params.toString());
      next.delete("new");
      router.replace(`${pathname}?${next.toString()}`, { scroll: false });
    }
  };
  // Start time grids around 07:30 the first time they mount.
  const attachScroller = useCallback((el: HTMLDivElement | null) => {
    scroller.current = el;
    if (el && el.dataset.scrolled !== "1") {
      el.scrollTop = 7.5 * HOUR_PX;
      el.dataset.scrolled = "1";
    }
  }, []);

  const nav = useCallback(
    (patch: Record<string, string>) => {
      const next = new URLSearchParams(params.toString());
      for (const [k, v] of Object.entries(patch)) next.set(k, v);
      router.replace(`${pathname}?${next.toString()}`, { scroll: false });
    },
    [params, pathname, router],
  );

  const items = useMemo(
    () => (query.data ?? []).filter((i) => !hiddenKinds.has(i.kind) && !(i.subjectId && hiddenSubjects.has(i.subjectId))),
    [query.data, hiddenKinds, hiddenSubjects],
  );
  const conflicts = useMemo(() => detectConflicts(items), [items]);
  const byDate = useMemo(() => {
    const m = new Map<IsoDate, CalendarItem[]>();
    for (const it of items) m.set(it.date, [...(m.get(it.date) ?? []), it]);
    return m;
  }, [items]);

  const title = (() => {
    if (view === "month") return f.dateOnly(anchor, "monthYear");
    if (view === "day") return f.dateOnly(anchor, "weekdayDayMonth");
    return `${f.dateOnly(range.from, "short")} – ${f.dateOnly(range.to, "short")}`;
  })();

  const openItem = (item: CalendarItem) => {
    if (item.kind === "event" && !item.external) setDialog({ mode: "event", id: item.sourceId });
    else if (item.kind === "recurring") setDialog({ mode: "recurring", id: item.sourceId, occurrenceDate: item.date });
    else if (item.kind === "deadline") router.push(`/assignments?task=${item.sourceId}`);
    else setDetails(item);
  };

  const applyMove = async (item: CalendarItem, start: Date, end: Date) => {
    try {
      if (item.kind === "event") await updateCalendarEvent(db, item.sourceId, { starts_at: start.toISOString(), ends_at: end.toISOString() });
      else if (item.kind === "session") await updateStudySession(db, item.sourceId, { starts_at: start.toISOString(), ends_at: end.toISOString() });
      await invalidate("calendar");
      toast({ title: t("cal.toasts.moved", { time: f.time(start) }), variant: "success" });
    } catch (e) {
      toast({ title: t(errorKey(e)), variant: "error" });
      await invalidate("calendar");
    }
  };

  // ── drag & drop (time grid) ────────────────────────────────────────────
  const onPointerDown = (e: ReactPointerEvent, item: CalendarItem, mode: "move" | "resize") => {
    if (!item.movable || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    (e.target as Element).setPointerCapture?.(e.pointerId);
    setDrag({ item, mode, originY: e.clientY, originDate: item.date, deltaMin: 0, date: item.date });
  };
  const onPointerMove = (e: ReactPointerEvent) => {
    if (!drag) return;
    const deltaMin = snapMinutes((e.clientY - drag.originY) / PX_PER_MIN);
    let date = drag.date;
    if (drag.mode === "move") {
      const el = document.elementsFromPoint(e.clientX, e.clientY).find((n) => (n as HTMLElement).dataset?.date) as HTMLElement | undefined;
      if (el?.dataset.date) date = el.dataset.date;
    }
    if (deltaMin !== drag.deltaMin || date !== drag.date) setDrag({ ...drag, deltaMin, date });
  };
  const preview = (d: DragState) => {
    const startMin = minutesIntoDay(d.item.start, timeZone);
    const dur = Math.round((d.item.end.getTime() - d.item.start.getTime()) / 60_000);
    if (d.mode === "resize") {
      const newDur = Math.max(15, dur + d.deltaMin);
      const s = zonedTimeToInstant(d.item.date, minutesToTime(startMin), timeZone);
      return { start: s, end: new Date(s.getTime() + newDur * 60_000) };
    }
    const newStart = Math.max(0, Math.min(24 * 60 - 15, startMin + d.deltaMin));
    const s = zonedTimeToInstant(d.date, minutesToTime(newStart), timeZone);
    return { start: s, end: new Date(s.getTime() + dur * 60_000) };
  };
  const onPointerUp = () => {
    if (!drag) return;
    const d = drag;
    setDrag(null);
    if (d.deltaMin === 0 && d.date === d.originDate) {
      openItem(d.item);
      return;
    }
    const { start, end } = preview(d);
    if (d.item.fixed) setConfirmMove({ item: d.item, start, end });
    else void applyMove(d.item, start, end);
  };

  const kindLabel = (k: CalendarItemKind) => t(`cal.kinds.${k}`);
  const nowMinutes = minutesIntoDay(now, timeZone);

  const renderBlock = (item: CalendarItem, layout: { column: number; columns: number } | undefined) => {
    const isDragging = drag?.item.key === item.key;
    const pos = isDragging ? preview(drag!) : { start: item.start, end: item.end };
    const top = (minutesIntoDay(pos.start, timeZone) - DAY_START_MIN) * PX_PER_MIN;
    const height = Math.max(18, ((pos.end.getTime() - pos.start.getTime()) / 60_000) * PX_PER_MIN - 2);
    const col = layout?.column ?? 0;
    const cols = layout?.columns ?? 1;
    const clash = conflicts.get(item.key);
    return (
      <div
        key={item.key}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && openItem(item)}
        onPointerDown={(e) => (item.movable ? onPointerDown(e, item, "move") : undefined)}
        onClick={() => !item.movable && openItem(item)}
        className={cn(
          "absolute overflow-hidden rounded-[8px] border-l-[3px] px-1.5 py-1 text-left text-caption shadow-xs outline-none transition-shadow focus-visible:ring-2 focus-visible:ring-ring",
          item.movable ? "cursor-grab active:cursor-grabbing" : "cursor-pointer",
          item.kind === "session" && "border-dashed",
          isDragging && "z-20 opacity-90 shadow-elevated",
          clash && "ring-2 ring-urgent/70",
        )}
        style={{
          ...itemStyle(item),
          borderLeftColor: "var(--accent)",
          top,
          height,
          left: `calc(${(col / cols) * 100}% + 2px)`,
          width: `calc(${100 / cols}% - 4px)`,
        }}
      >
        <p className="flex items-center gap-1 truncate font-semibold">
          {clash ? <AlertTriangle aria-hidden className="size-3 shrink-0 text-urgent-text" /> : null}
          {item.kind === "recurring" ? <Repeat aria-hidden className="size-3 shrink-0" /> : null}
          {item.fixed && item.movable ? <Lock aria-hidden className="size-3 shrink-0 opacity-60" /> : null}
          <span className="truncate">{item.title}</span>
          {/* The block's accessible name is its visible text (WCAG 2.5.3); short blocks hide the time line, so it is repeated for screen readers. */}
          {height > 30 ? null : <span className="sr-only">{`, ${f.time(pos.start)}–${f.time(pos.end)}`}</span>}
          {clash ? <span className="sr-only">{`, ${t("calendar.conflictCount", { count: clash.length })}`}</span> : null}
        </p>
        {height > 30 ? (
          <p className="truncate">
            {f.time(pos.start)}–{f.time(pos.end)}
            {item.subtitle ? ` · ${item.subtitle}` : ""}
          </p>
        ) : null}
        {item.movable ? (
          <span
            aria-hidden
            onPointerDown={(e) => onPointerDown(e, item, "resize")}
            className="absolute inset-x-0 bottom-0 h-2 cursor-ns-resize"
          />
        ) : null}
      </div>
    );
  };

  const timeGrid = (days: IsoDate[]) => (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="grid border-b border-border" style={{ gridTemplateColumns: `56px repeat(${days.length}, minmax(0,1fr))` }}>
        <div />
        {days.map((d) => {
          const allDay = (byDate.get(d) ?? []).filter((i) => i.allDay);
          return (
            <div key={d} className="border-l border-border px-1.5 pb-2 pt-1">
              <button type="button" onClick={() => nav({ view: "day", date: d })} className="flex items-baseline gap-1.5 rounded-[8px] px-1 hover:bg-hover">
                <span className="text-caption uppercase text-foreground-muted">{f.dateOnly(d, "weekdayShort")}</span>
                <span className={cn("grid size-7 place-items-center rounded-full text-body font-semibold", d === today && "bg-primary text-primary-foreground")}>{Number(d.slice(8))}</span>
              </button>
              <div className="mt-1 space-y-1">
                {allDay.map((i) => (
                  <button key={i.key} type="button" onClick={() => openItem(i)} className="block w-full truncate rounded-[6px] border-l-[3px] px-1.5 py-0.5 text-left text-caption font-medium" style={{ ...itemStyle(i), borderLeftColor: "var(--accent)" }}>
                    {i.kind === "deadline" ? <CalendarClock aria-hidden className="mr-1 inline size-3" /> : null}
                    {i.title}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      <div ref={attachScroller} className="relative min-h-0 flex-1 overflow-y-auto" onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={() => setDrag(null)}>
        <div className="grid" style={{ gridTemplateColumns: `56px repeat(${days.length}, minmax(0,1fr))`, height: 24 * HOUR_PX }}>
          <div className="relative">
            {Array.from({ length: 24 }, (_, h) => (
              <span key={`hour-${h}`} className="absolute right-2 -translate-y-1/2 text-caption tabular-nums text-foreground-muted" style={{ top: h * HOUR_PX }}>
                {h === 0 ? "" : f.time(zonedTimeToInstant(today, `${String(h).padStart(2, "0")}:00`, timeZone))}
              </span>
            ))}
          </div>
          {days.map((d) => {
            const dayItems = (byDate.get(d) ?? []).filter((i) => !i.allDay);
            const moving = drag && drag.mode === "move" && drag.date === d && drag.originDate !== d ? [drag.item] : [];
            const shown = [...dayItems.filter((i) => !(drag && drag.item.key === i.key && drag.date !== d)), ...moving];
            const layout = layoutDay(shown);
            return (
              <div
                key={d}
                data-date={d}
                className={cn("relative border-l border-border", isoWeekday(d) >= 6 && "bg-background-secondary/40")}
                onDoubleClick={(e) => {
                  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                  const minutes = snapMinutes((e.clientY - rect.top) / PX_PER_MIN, 30);
                  setDialog({ mode: "create", date: d, startMinutes: minutes });
                }}
              >
                {Array.from({ length: 24 }, (_, h) => (
                  <div key={`hour-${h}`} aria-hidden className="pointer-events-none absolute inset-x-0 border-t border-border/70" style={{ top: h * HOUR_PX }} />
                ))}
                {shown.map((i) => renderBlock(i, layout.get(i.key)))}
                {d === today ? (
                  <div aria-hidden className="pointer-events-none absolute inset-x-0 z-10 flex items-center" style={{ top: nowMinutes * PX_PER_MIN }}>
                    <span className="-ml-1 size-2.5 rounded-full bg-urgent" />
                    <span className="h-0.5 flex-1 bg-urgent" />
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );

  const monthGrid = () => {
    const month = anchor.slice(0, 7);
    return (
      <div className="grid flex-1 grid-cols-7 grid-rows-[auto_repeat(6,minmax(0,1fr))]">
        {range.days.slice(0, 7).map((d) => (
          <div key={d} className="border-b border-border px-2 py-1.5 text-caption uppercase text-foreground-muted">
            {f.dateOnly(d, "weekdayShort")}
          </div>
        ))}
        {range.days.map((d) => {
          const list = byDate.get(d) ?? [];
          const shown = list.slice(0, 3);
          return (
            <div key={d} className={cn("min-h-24 border-b border-l border-border p-1.5", !d.startsWith(month) && "bg-background-secondary/50 text-foreground-muted")}>
              <button type="button" onClick={() => nav({ view: "day", date: d })} className={cn("mb-1 grid size-6 place-items-center rounded-full text-caption font-semibold hover:bg-hover", d === today && "bg-primary text-primary-foreground hover:bg-primary")}>
                {Number(d.slice(8))}
              </button>
              <ul className="space-y-0.5">
                {shown.map((i) => (
                  <li key={i.key}>
                    <button type="button" onClick={() => openItem(i)} className="flex w-full items-center gap-1 truncate rounded-[6px] px-1 text-left text-caption hover:bg-hover">
                      <SubjectDot size="xs" color={i.color ? hexToColorKey(i.color) : "slate"} />
                      {!i.allDay ? <span className="tabular-nums text-foreground-muted">{f.time(i.start)}</span> : null}
                      <span className={cn("truncate", conflicts.has(i.key) && "text-urgent-text")}>{i.title}</span>
                    </button>
                  </li>
                ))}
                {list.length > 3 ? (
                  <li>
                    <button type="button" onClick={() => nav({ view: "day", date: d })} className="px-1 text-caption font-medium text-primary-text hover:underline">
                      {t("calendar.moreEvents", { count: list.length - 3 })}
                    </button>
                  </li>
                ) : null}
              </ul>
            </div>
          );
        })}
      </div>
    );
  };

  const agenda = () => {
    const days = range.days.filter((d) => (byDate.get(d) ?? []).length);
    if (!days.length) return <EmptyState icon={<CalendarClock />} title={t("calendar.empty")} description={t("cal.emptyAgenda")} />;
    return (
      <ol className="divide-y divide-border overflow-y-auto">
        {days.map((d) => (
          <li key={d} className="grid gap-3 px-4 py-4 sm:grid-cols-[160px_1fr]">
            <p className={cn("text-small font-semibold", d === today && "text-primary-text")}>{f.dateOnly(d, "weekdayDayMonth")}</p>
            <ul className="space-y-1.5">
              {(byDate.get(d) ?? []).map((i) => (
                <li key={i.key}>
                  <button type="button" onClick={() => openItem(i)} className="flex w-full items-center gap-3 rounded-[10px] px-2 py-1.5 text-left hover:bg-hover">
                    <span className="w-24 shrink-0 text-small tabular-nums text-foreground-muted">{i.allDay ? t("common.time.allDay") : `${f.time(i.start)}–${f.time(i.end)}`}</span>
                    <SubjectDot color={i.color ? hexToColorKey(i.color) : "slate"} />
                    <span className="min-w-0 flex-1 truncate text-body">{i.title}</span>
                    <Badge variant="outline">{kindLabel(i.kind)}</Badge>
                    {conflicts.has(i.key) ? (
                      <Tooltip content={t("calendar.conflict", { title: conflicts.get(i.key)![0] })}>
                        <AlertTriangle aria-label={t("calendar.conflictCount", { count: conflicts.get(i.key)!.length })} className="size-4 text-urgent-text" />
                      </Tooltip>
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
    );
  };

  const conflictTotal = new Set([...conflicts.keys()]).size;
  const noData = query.isSuccess && (query.data ?? []).length === 0;

  return (
    <div className="mx-auto flex h-[calc(100dvh-7.5rem)] max-w-[1400px] flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="mr-2 text-h2">{t("calendar.title")}</h1>
        <div className="flex items-center gap-1">
          <IconButton label={t("calendar.actions.previous")} onClick={() => nav({ date: stepAnchor(view, anchor, -1) })}>
            <ChevronLeft />
          </IconButton>
          <Button variant="outline" size="sm" onClick={() => nav({ date: today })}>
            {t("calendar.actions.today")}
          </Button>
          <IconButton label={t("calendar.actions.next")} onClick={() => nav({ date: stepAnchor(view, anchor, 1) })}>
            <ChevronRight />
          </IconButton>
        </div>
        <p className="text-body font-medium" aria-live="polite">
          {title}
        </p>
        {conflictTotal > 0 ? (
          <Badge variant="urgent">
            <AlertTriangle aria-hidden /> {t("calendar.conflictCount", { count: Math.ceil(conflictTotal / 2) })}
          </Badge>
        ) : null}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <SegmentedControl<CalendarViewMode>
            aria-label={t("cal.viewLabel")}
            size="sm"
            value={view}
            onValueChange={(v) => nav({ view: v })}
            options={CALENDAR_VIEWS.map((v) => ({ value: v, label: v === "workload" ? t("planWeb.workloadView") : t(`calendar.views.${v}`) }))}
          />
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" size="sm" leadingIcon={<Filter />}>
                {t("common.actions.filter")}
                {hiddenKinds.size + hiddenSubjects.size ? <Badge variant="primary">{hiddenKinds.size + hiddenSubjects.size}</Badge> : null}
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-72 space-y-4">
              <fieldset className="space-y-2">
                <legend className="text-label">{t("cal.show")}</legend>
                {KIND_FILTERS.map((k) => (
                  <label key={k} className="flex items-center gap-2 text-small">
                    <Checkbox
                      checked={!hiddenKinds.has(k)}
                      onCheckedChange={(c) => setHiddenKinds((s) => { const n = new Set(s); if (c) n.delete(k); else n.add(k); return n; })}
                    />
                    {kindLabel(k)}
                  </label>
                ))}
              </fieldset>
              {(subjects.data ?? []).length ? (
                <fieldset className="space-y-2">
                  <legend className="text-label">{t("nav.subjects")}</legend>
                  {subjects.data!.map((s) => (
                    <label key={s.id} className="flex items-center gap-2 text-small">
                      <Checkbox
                        checked={!hiddenSubjects.has(s.id)}
                        onCheckedChange={(c) => setHiddenSubjects((set) => { const n = new Set(set); if (c) n.delete(s.id); else n.add(s.id); return n; })}
                      />
                      <SubjectDot color={hexToColorKey(s.color, s.name)} /> {s.name}
                    </label>
                  ))}
                </fieldset>
              ) : null}
            </PopoverContent>
          </Popover>
          <GeneratePlanButton label={t("planWeb.generatePlan")} size="sm" />
          <Button size="sm" leadingIcon={<Plus />} onClick={() => setDialog({ mode: "create", date: anchor < today && view !== "day" ? today : anchor })}>
            {t("calendar.actions.addEvent")}
          </Button>
        </div>
      </div>

      {noData ? (
        <Card variant="muted" className="flex flex-wrap items-center gap-3 px-4 py-3 text-small">
          <BookOpen aria-hidden className="size-4 text-primary-text" />
          <span className="flex-1">{t("cal.setupHint")}</span>
          <Button asChild size="sm" variant="outline">
            <Link href="/settings?section=academic">{t("cal.addTimetable")}</Link>
          </Button>
        </Card>
      ) : null}

      <Card className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {query.isPending ? (
          <div className="space-y-3 p-4">
            <Skeleton className="h-10" />
            <Skeleton className="h-[60vh]" />
          </div>
        ) : query.isError ? (
          <ErrorState title={t("errors.server.title")} description={t(errorKey(query.error))} onRetry={() => query.refetch()} retryLabel={t("common.actions.retry")} />
        ) : view === "month" ? (
          monthGrid()
        ) : view === "agenda" ? (
          agenda()
        ) : view === "workload" ? (
          <WorkloadOverview from={range.from} to={range.to} />
        ) : (
          timeGrid(range.days)
        )}
      </Card>
      {view === "week" || view === "threeDay" ? (
        <div className="px-1">
          <WorkloadChart from={range.from} to={range.to} compact />
        </div>
      ) : null}
      <p className="text-caption text-foreground-muted">{t("cal.dragHint")}</p>

      <EventDialog target={activeDialog} onOpenChange={(o) => !o && closeDialog()} />
      <ConfirmDialog
        open={confirmMove !== null}
        onOpenChange={(o) => !o && setConfirmMove(null)}
        title={t("cal.confirmMoveTitle")}
        description={confirmMove ? t("cal.confirmMoveBody", { title: confirmMove.item.title, time: `${f.date(confirmMove.start, "weekdayDayMonth")} ${f.time(confirmMove.start)}` }) : undefined}
        confirmLabel={t("cal.moveAnyway")}
        cancelLabel={t("common.actions.cancel")}
        onConfirm={async () => {
          if (confirmMove) await applyMove(confirmMove.item, confirmMove.start, confirmMove.end);
          setConfirmMove(null);
        }}
      />
      <ConfirmDialog
        open={details !== null}
        onOpenChange={(o) => !o && setDetails(null)}
        title={details?.title ?? ""}
        description={
          details
            ? `${kindLabel(details.kind)} · ${f.date(details.start, "weekdayDayMonth")} ${f.time(details.start)}–${f.time(details.end)}${details.subtitle ? ` · ${details.subtitle}` : ""}${details.external ? ` · ${t("cal.externalReadOnly")}` : ""}`
            : undefined
        }
        confirmLabel={details?.kind === "lesson" ? t("cal.editTimetable") : t("common.actions.ok")}
        cancelLabel={t("common.actions.close")}
        onConfirm={() => {
          if (details?.kind === "lesson") router.push("/settings?section=academic");
          setDetails(null);
        }}
      />
    </div>
  );
}
