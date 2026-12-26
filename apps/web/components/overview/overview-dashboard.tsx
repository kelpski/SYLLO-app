"use client";

import { BackpackCard, FreeTimeCard, PlanActionsCard, PredictedFinish, RecommendationCard } from "@/components/planning/today-panels";
import { greetingKeyFor, hourInZone } from "@syllo/i18n";
import {
  ArrowRight,
  BookOpen,
  CalendarClock,
  CalendarPlus,
  CalendarRange,
  Check,
  ClipboardPlus,
  GraduationCap,
  MapPin,
  PanelRightClose,
  PanelRightOpen,
  ScanLine,
  Sparkles,
  Timer,
} from "lucide-react";
import Link from "next/link";
import { useMemo, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { useNow } from "@/lib/use-now";
import { motion } from "motion/react";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, EmptyState, ErrorState, IconButton, ProgressRing, Skeleton, SubjectChip, SubjectDot, cn, useShouldReduceMotion } from "@syllo/ui";
import { useAppSession, useRegion } from "@/components/app-session";
import { useQuickAdd } from "@/components/shell/quick-add";
import { TaskRowItem } from "@/components/tasks/task-row";
import { errorKey, useCalendarItems, useLessons, useSubjects, useTasks } from "@/lib/data/queries";
import { useFormat } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { hexToColorKey } from "@/lib/subjects/appearance";
import { daysBetweenDates } from "@/lib/tasks/filters";
import { dailySummary, nextLesson, topPriorities, upcomingAssessments } from "@/lib/tasks/overview";
import { useTaskActions } from "@/lib/tasks/use-task-actions";
import { addDays, localIsoDate } from "@/lib/time";

const PANEL_KEY = "syllo-overview-panel";
const PANEL_EVENT = "syllo-overview-panel";

function subscribePanel(cb: () => void) {
  window.addEventListener(PANEL_EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(PANEL_EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

export function OverviewDashboard() {
  const t = useT();
  const f = useFormat();
  const session = useAppSession();
  const { timeZone } = useRegion();
  const quickAdd = useQuickAdd();
  const actions = useTaskActions();
  const reduce = useShouldReduceMotion();
  const now = useNow();
  const router = useRouter();
  const panelOpen = useSyncExternalStore(subscribePanel, () => localStorage.getItem(PANEL_KEY) !== "closed", () => true);
  const today = localIsoDate(now, timeZone);

  const dueToday = useTasks("today");
  const overdue = useTasks("overdue");
  const upcoming = useTasks("upcoming");
  const week = useTasks("week");
  const completed = useTasks("completed", { limit: 100 });
  const subjects = useSubjects();
  const lessons = useLessons();
  const todayItems = useCalendarItems(today, today);

  const subjectById = useMemo(() => new Map((subjects.data ?? []).map((s) => [s.id, s])), [subjects.data]);
  const summary = useMemo(
    () => dailySummary({ dueToday: dueToday.data ?? [], overdue: overdue.data ?? [], completedRecently: completed.data ?? [], today, timeZone }),
    [dueToday.data, overdue.data, completed.data, today, timeZone],
  );
  const active = useTasks("all");
  const priorities = useMemo(() => topPriorities(active.data ?? [], today), [active.data, today]);
  const assessments = useMemo(() => upcomingAssessments([...(dueToday.data ?? []), ...(upcoming.data ?? [])], today), [dueToday.data, upcoming.data, today]);
  const lesson = useMemo(() => nextLesson(todayItems.data ?? [], now), [todayItems.data, now]);
  const timeline = (todayItems.data ?? []).filter((i) => i.end.getTime() > now.getTime() || i.allDay);

  const name = session.profile.preferred_name;
  const hour = hourInZone(now, timeZone);
  const greeting = t(greetingKeyFor(hour, { withName: Boolean(name) }), name ? { name } : undefined);

  const loading = dueToday.isPending || overdue.isPending || upcoming.isPending || subjects.isPending || active.isPending;
  const failed = dueToday.error ?? overdue.error ?? upcoming.error ?? subjects.error;
  const isNew = !loading && (subjects.data ?? []).length === 0 && priorities.length === 0 && (completed.data ?? []).length === 0;

  const togglePanel = () => {
    localStorage.setItem(PANEL_KEY, panelOpen ? "closed" : "open");
    window.dispatchEvent(new Event(PANEL_EVENT));
  };

  if (failed) {
    return (
      <Card className="mx-auto max-w-2xl">
        <ErrorState title={t("errors.server.title")} description={t(errorKey(failed))} onRetry={() => void Promise.all([dueToday.refetch(), overdue.refetch(), upcoming.refetch(), subjects.refetch()])} retryLabel={t("common.actions.retry")} />
      </Card>
    );
  }

  return (
    <div className="mx-auto max-w-[1400px]">
      <div className="mb-6 flex items-end justify-between gap-4">
        <div>
          <p className="text-small text-foreground-muted">{f.date(now, "weekdayDayMonth")}</p>
          <motion.h1 initial={reduce ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="text-h1">
            {greeting}
          </motion.h1>
        </div>
        <IconButton className="hidden xl:inline-flex" label={panelOpen ? t("dash.hidePanel") : t("dash.showPanel")} onClick={togglePanel}>
          {panelOpen ? <PanelRightClose /> : <PanelRightOpen />}
        </IconButton>
      </div>

      {isNew ? <GettingStarted hasSubjects={false} hasLessons={(lessons.data ?? []).length > 0} onAddTask={() => quickAdd.open()} /> : null}

      <div className={cn("grid gap-6", panelOpen && "xl:grid-cols-[minmax(0,1fr)_320px]")}>
        <div className="min-w-0 space-y-6">
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
            <Card padding="lg" className="flex items-center gap-6">
              {loading ? (
                <Skeleton className="size-28 rounded-full" />
              ) : (
                <ProgressRing
                  size={112}
                  strokeWidth={10}
                  value={summary.done}
                  max={Math.max(1, summary.total)}
                  label={t("dashboard.overview.title")}
                  valueText={t("dash.ringValue", { done: summary.done, total: summary.total })}
                >
                  <span className="text-center leading-tight">
                    <span className="block text-h3">{summary.total ? `${summary.done}/${summary.total}` : "–"}</span>
                    <span className="block text-caption font-normal text-foreground-muted">{t("dash.doneLabel")}</span>
                  </span>
                </ProgressRing>
              )}
              <div className="min-w-0 space-y-2">
                <h2 className="text-h4">{t("dashboard.overview.title")}</h2>
                <p className="text-body text-foreground-secondary">{t("dashboard.overview.tasksDue", { count: summary.remaining })}</p>
                {(overdue.data ?? []).length ? <p className="text-small text-urgent-text">{t("dash.overdueCount", { count: overdue.data!.length })}</p> : null}
                <p className="text-small text-foreground-muted">
                  {summary.remainingMinutes > 0 ? t("dash.remainingTime", { duration: f.duration(summary.remainingMinutes) }) : summary.remaining ? t("dash.noEstimates") : t("dashboard.completion.daySubtitle")}
                  {summary.unestimated && summary.remainingMinutes > 0 ? ` ${t("dash.plusUnestimated", { count: summary.unestimated })}` : ""}
                </p>
                <PredictedFinish />
              </div>
            </Card>

            <Card padding="lg" className="flex flex-col justify-between gap-3">
              <div className="flex items-center justify-between">
                <h2 className="text-h4">{t("dashboard.nextLesson.title")}</h2>
                <BookOpen aria-hidden className="size-5 text-foreground-muted" />
              </div>
              {todayItems.isPending ? (
                <Skeleton className="h-16" />
              ) : lesson ? (
                <div className="flex items-center gap-4">
                  <span className="h-12 w-1.5 rounded-full" style={{ backgroundColor: `var(--color-subject-${hexToColorKey(lesson.item.color)})` }} aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-h4">{lesson.item.title}</p>
                    <p className="flex items-center gap-2 text-small text-foreground-muted">
                      {f.time(lesson.item.start)}–{f.time(lesson.item.end)}
                      {lesson.item.subtitle ? (
                        <span className="inline-flex items-center gap-1">
                          <MapPin aria-hidden className="size-3.5" />
                          {t("dashboard.nextLesson.room", { room: lesson.item.subtitle })}
                        </span>
                      ) : null}
                    </p>
                  </div>
                  <Badge variant={lesson.inProgress ? "success" : "primary"} size="md">
                    {lesson.inProgress
                      ? t("dashboard.nextLesson.now")
                      : t("dashboard.nextLesson.inMinutes", { minutes: Math.max(1, Math.round((lesson.item.start.getTime() - now.getTime()) / 60_000)) })}
                  </Badge>
                </div>
              ) : (
                <p className="text-body text-foreground-secondary">{(lessons.data ?? []).length ? t("dashboard.nextLesson.noMore") : t("dash.noTimetable")}</p>
              )}
              {!(lessons.data ?? []).length && !todayItems.isPending ? (
                <Link href="/settings?section=academic" className="text-small font-medium text-primary-text hover:underline">
                  {t("cal.addTimetable")}
                </Link>
              ) : null}
            </Card>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <RecommendationCard />
            <PlanActionsCard />
          </div>

          <Card>
            <CardHeader className="flex-row items-center justify-between">
              <CardTitle>{t("dashboard.priorities.title")}</CardTitle>
              <Link href="/assignments" className="inline-flex items-center gap-1 text-small font-medium text-primary-text hover:underline">
                {t("dashboard.priorities.viewAll")} <ArrowRight aria-hidden className="size-4" />
              </Link>
            </CardHeader>
            <CardContent className="px-2 pb-2">
              {loading ? (
                <div className="space-y-2 px-3 pb-3">
                  {[0, 1, 2].map((n) => (
                    <Skeleton key={`skeleton-${n}`} className="h-12" />
                  ))}
                </div>
              ) : priorities.length === 0 ? (
                <EmptyState size="sm" icon={<Check />} title={t("dashboard.completion.title")} description={t("dash.prioritiesEmpty")} />
              ) : (
                <ul className="space-y-0.5">
                  {priorities.map((task) => (
                    <TaskRowItem
                      key={task.id}
                      task={task}
                      subject={task.subject_id ? subjectById.get(task.subject_id) : undefined}
                      today={today}
                      selected={false}
                      focused={false}
                      selectionMode={false}
                      onToggleSelect={() => {}}
                      onOpen={() => router.push(`/assignments?task=${task.id}`)}
                      onToggleComplete={(c) => void (c ? actions.complete(task) : actions.reopen(task))}
                    />
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <section aria-labelledby="assessments-title" className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 id="assessments-title" className="text-h4">
                {t("dashboard.assessments.title")}
              </h2>
              <Link href="/assignments?view=byCategory" className="text-small font-medium text-primary-text hover:underline">
                {t("common.actions.seeAll")}
              </Link>
            </div>
            {assessments.length === 0 ? (
              <Card variant="muted" padding="md" className="text-small text-foreground-secondary">
                {t("dashboard.assessments.empty")}
              </Card>
            ) : (
              <ul className="flex snap-x gap-4 overflow-x-auto pb-2">
                {assessments.map((a) => {
                  const s = a.subject_id ? subjectById.get(a.subject_id) : undefined;
                  const days = daysBetweenDates(today, a.due_date!);
                  return (
                    <li key={a.id} className="w-64 shrink-0 snap-start">
                      <Link href={`/assignments?task=${a.id}`} className="block h-full">
                        <Card variant="interactive" padding="md" className="h-full space-y-3">
                          <div className="flex items-center justify-between">
                            {s ? <SubjectChip name={s.name} color={hexToColorKey(s.color, s.name)} /> : <span />}
                            <GraduationCap aria-hidden className="size-4 text-foreground-muted" />
                          </div>
                          <p className="line-clamp-2 text-body font-semibold">{a.title}</p>
                          <div className="flex items-end justify-between">
                            <span className="text-small text-foreground-muted">{f.dateOnly(a.due_date!, "weekdayDayMonth")}</span>
                            <span className="text-right">
                              <span className="block text-h3 tabular-nums">{days}</span>
                              <span className="text-caption text-foreground-muted">{t("dash.daysLeft", { count: days })}</span>
                            </span>
                          </div>
                        </Card>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <Card>
            <CardHeader>
              <CardTitle>{t("dashboard.timeline.title")}</CardTitle>
            </CardHeader>
            <CardContent>
              {todayItems.isPending ? (
                <Skeleton className="h-24" />
              ) : timeline.length === 0 ? (
                <p className="text-small text-foreground-muted">{t("dashboard.timeline.empty")}</p>
              ) : (
                <ol className="relative space-y-3 border-l border-border pl-5">
                  <li className="relative text-caption font-semibold text-urgent-text">
                    <span aria-hidden className="absolute -left-[26px] top-1 size-2.5 rounded-full bg-urgent" />
                    {t("dashboard.timeline.now")} · {f.time(now)}
                  </li>
                  {timeline.map((i) => (
                    <li key={i.key} className="relative">
                      <span aria-hidden className="absolute -left-[25px] top-1.5 size-2 rounded-full" style={{ backgroundColor: `var(--color-subject-${i.color ? hexToColorKey(i.color) : "slate"})` }} />
                      <p className="text-small font-medium">
                        <span className="mr-2 tabular-nums text-foreground-muted">{i.allDay ? t("common.time.allDay") : `${f.time(i.start)}–${f.time(i.end)}`}</span>
                        {i.title}
                      </p>
                      <p className="text-caption text-foreground-muted">{t(`cal.kinds.${i.kind}`)}{i.subtitle ? ` · ${i.subtitle}` : ""}</p>
                    </li>
                  ))}
                </ol>
              )}
            </CardContent>
          </Card>
        </div>

        {panelOpen ? (
          <div className="space-y-6">
            <FreeTimeCard />
            <BackpackCard />
            <Card>
              <CardHeader>
                <CardTitle>{t("dashboard.quickActions.title")}</CardTitle>
              </CardHeader>
              <CardContent className="grid grid-cols-2 gap-2">
                <QuickAction icon={<ClipboardPlus />} label={t("dashboard.quickActions.addTask")} onClick={() => quickAdd.open({ dueDate: today })} />
                <QuickAction icon={<CalendarPlus />} label={t("dashboard.quickActions.addEvent")} href="/calendar?new=event" />
                <QuickAction icon={<ScanLine />} label={t("dashboard.quickActions.import")} href="/import" />
                <QuickAction icon={<Timer />} label={t("dashboard.quickActions.startFocus")} href="/focus" />
                <QuickAction icon={<Sparkles />} label={t("dashboard.quickActions.askAi")} href="/assistant" />
                <QuickAction icon={<CalendarRange />} label={t("dashboard.quickActions.planWeek")} href="/calendar?view=week" />
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>{t("common.time.thisWeek")}</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="space-y-1">
                  {Array.from({ length: 7 }, (_, i) => addDays(today, i)).map((d) => {
                    const due = (week.data ?? []).concat(upcoming.data ?? []).filter((task, idx, arr) => task.due_date === d && arr.findIndex((x) => x.id === task.id) === idx);
                    return (
                      <li key={d} className="flex items-center justify-between rounded-[10px] px-2 py-1.5 text-small hover:bg-hover">
                        <Link href={`/calendar?view=day&date=${d}`} className="flex-1">
                          <span className={cn(d === today && "font-semibold text-primary-text")}>{f.dateOnly(d, "weekdayShort")} {Number(d.slice(8))}</span>
                        </Link>
                        <span className="flex items-center gap-1">
                          {due.slice(0, 4).map((task) => {
                            const s = task.subject_id ? subjectById.get(task.subject_id) : undefined;
                            return <SubjectDot key={task.id} size="xs" color={s ? hexToColorKey(s.color, s.name) : "slate"} label={task.title} />;
                          })}
                          <span className="min-w-12 whitespace-nowrap text-right text-caption text-foreground-muted">{due.length ? t("common.count.tasks", { count: due.length }) : "—"}</span>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </CardContent>
            </Card>
            {(subjects.data ?? []).length ? (
              <Card>
                <CardHeader className="flex-row items-center justify-between">
                  <CardTitle>{t("nav.subjects")}</CardTitle>
                  <Link href="/subjects" className="text-small font-medium text-primary-text hover:underline">
                    {t("common.actions.seeAll")}
                  </Link>
                </CardHeader>
                <CardContent className="flex flex-wrap gap-2">
                  {subjects.data!.slice(0, 12).map((s) => (
                    <Link key={s.id} href={`/assignments?subject=${s.id}`}>
                      <SubjectChip name={s.name} color={hexToColorKey(s.color, s.name)} />
                    </Link>
                  ))}
                </CardContent>
              </Card>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function QuickAction({ icon, label, href, onClick }: { icon: React.ReactNode; label: string; href?: string; onClick?: () => void }) {
  const cls = "flex flex-col items-start gap-2 rounded-[14px] border border-border bg-card p-3 text-left text-small font-medium transition-colors hover:border-border-strong hover:bg-hover [&_svg]:size-5 [&_svg]:text-primary-text";
  return href ? (
    <Link href={href} className={cls}>
      {icon}
      {label}
    </Link>
  ) : (
    <button type="button" onClick={onClick} className={cls}>
      {icon}
      {label}
    </button>
  );
}

function GettingStarted({ hasSubjects, hasLessons, onAddTask }: { hasSubjects: boolean; hasLessons: boolean; onAddTask: () => void }) {
  const t = useT();
  const steps = [
    { id: "subjects", done: hasSubjects, title: t("dash.start.subjects"), body: t("dash.start.subjectsBody"), action: <Button asChild size="sm"><Link href="/subjects">{t("subjectsPage.add")}</Link></Button> },
    { id: "timetable", done: hasLessons, title: t("dash.start.timetable"), body: t("dash.start.timetableBody"), action: <Button asChild size="sm" variant="outline"><Link href="/settings?section=academic">{t("cal.addTimetable")}</Link></Button> },
    { id: "task", done: false, title: t("dash.start.task"), body: t("dash.start.taskBody"), action: <Button size="sm" variant="outline" onClick={onAddTask}>{t("tasks.actions.add")}</Button> },
  ];
  return (
    <Card variant="ai" padding="lg" className="mb-6 space-y-4">
      <div>
        <h2 className="text-h3">{t("dash.start.title")}</h2>
        <p className="text-body text-foreground-secondary">{t("dash.start.body")}</p>
      </div>
      <ol className="grid gap-3 md:grid-cols-3">
        {steps.map((s, i) => (
          <li key={s.id} className="flex flex-col gap-2 rounded-[14px] border border-border bg-card p-4">
            <span className={cn("grid size-7 place-items-center rounded-full text-small font-semibold", s.done ? "bg-success text-white" : "bg-primary-soft text-primary-text")}>{s.done ? <Check aria-hidden className="size-4" /> : i + 1}</span>
            <p className="text-body font-semibold">{s.title}</p>
            <p className="flex-1 text-small text-foreground-secondary">{s.body}</p>
            <div>{s.action}</div>
          </li>
        ))}
      </ol>
      <p className="flex items-center gap-1.5 text-caption text-foreground-muted">
        <CalendarClock aria-hidden className="size-3.5" />
        {t("dash.start.honest")}
      </p>
    </Card>
  );
}
