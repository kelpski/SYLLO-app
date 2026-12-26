"use client";

import { isProRequired, ProUpgradeCard } from "@/components/billing/pro-upgrade-card";
import type { Insight } from "@syllo/planning-engine";
import { Button, Card, DateInput, SegmentedControl } from "@syllo/ui";
import { CalendarClock, CheckCircle2, Clock, GraduationCap, Hourglass, Lightbulb, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useRegion } from "@/components/app-session";
import { PageHeader } from "@/components/page-header";
import { useAcademicTerms, useQuery, useSubjects } from "@/lib/data/queries";
import { useFormat } from "@/lib/format";
import { useLocale } from "@/lib/i18n/client";
import { weekdayName } from "@syllo/i18n";
import {
  completionTrend,
  dailyWorkload,
  durationAccuracy,
  hasAnyActivity,
  minutesBySubject,
  monthHeatmap,
  preparationProgress,
  resolveRange,
  studyByDay,
  summarize,
  type RangePreset,
} from "@/lib/study/analytics";
import { gradeTrend } from "@/lib/study/grades";
import { sk, useAllTasks, useGrades, useSessionsBetween, useStudyApi } from "@/lib/study/queries";
import { useST } from "@/lib/study/use-st";
import { hexToColorKey } from "@/lib/subjects/appearance";
import { addDays, localIsoDate, zonedTimeToInstant, type IsoDate } from "@/lib/time";
import { useNow } from "@/lib/use-now";
import { BarChart, ChartCard, Heatmap, LineChart, ShareBars } from "./charts";
import { InfoNote, LoadingCards, QueryError, StatTile, SubjectLabel } from "./common";
import { withContentKeys } from "@syllo/utils";

interface InsightsResponse {
  insights: Insight[];
  windowDays: number;
}

export function AnalyticsDashboard() {
  const st = useST();
  const fmt = useFormat();
  const locale = useLocale();
  const now = useNow();
  const { timeZone, weekStart } = useRegion();
  const api = useStudyApi();
  const today = localIsoDate(now, timeZone);
  const terms = useAcademicTerms();
  const [preset, setPreset] = useState<RangePreset>("week");
  const [custom, setCustom] = useState<{ from: IsoDate; to: IsoDate }>({ from: addDays(today, -13), to: today });
  const currentTerm = (terms.data ?? []).find((t) => t.is_current) ?? (terms.data ?? []).find((t) => t.starts_on <= today && t.ends_on >= today);
  const range = resolveRange(preset, today, { weekStart, term: currentTerm ? { from: currentTerm.starts_on as IsoDate, to: currentTerm.ends_on as IsoDate } : null, custom });

  const monthStart = `${today.slice(0, 7)}-01` as IsoDate;
  const fetchFrom = zonedTimeToInstant(addDays(range.from < monthStart ? range.from : monthStart, -1), "00:00", timeZone);
  const horizon = addDays(today, 14);
  const fetchTo = zonedTimeToInstant(addDays(range.to > horizon ? range.to : horizon, 2), "00:00", timeZone);
  const tasks = useAllTasks();
  const sessions = useSessionsBetween(fetchFrom, fetchTo);
  const grades = useGrades();
  const subjects = useSubjects(true);
  const insights = useQuery({ queryKey: sk.insights(), queryFn: () => api.get<InsightsResponse>("/api/v1/insights") });

  const subjectById = useMemo(() => new Map((subjects.data ?? []).map((s) => [s.id, s])), [subjects.data]);
  const T = useMemo(() => tasks.data ?? [], [tasks.data]);
  const S = useMemo(() => sessions.data ?? [], [sessions.data]);

  if (tasks.isPending || sessions.isPending) return <LoadingCards count={6} />;
  if (tasks.isError || sessions.isError) return <QueryError onRetry={() => { void tasks.refetch(); void sessions.refetch(); }} />;

  const summary = summarize({ tasks: T, sessions: S, range, today, timeZone });
  const days = studyByDay(S, range, timeZone);
  const trend = completionTrend(T, S, range, timeZone);
  const bySubject = minutesBySubject(S, T, range, timeZone);
  const heat = monthHeatmap(S, range.to < today ? range.to : today, timeZone);
  const workload = dailyWorkload(T, S, { from: today, to: addDays(today, 13) }, timeZone);
  const accuracy = durationAccuracy(T, range, timeZone);
  const prep = preparationProgress(T, today);
  const gTrend = gradeTrend((grades.data ?? []).filter((g) => g.graded_on >= range.from && g.graded_on <= range.to));
  const nothing = !hasAnyActivity(T, S);
  const dur = fmt.duration;
  const dayLabel = (d: IsoDate) => fmt.dateOnly(d, "short");
  const subjectName = (id: string | null) => (id ? (subjectById.get(id)?.name ?? st("common2.noSubject")) : st("common2.noSubject"));

  const studyBars =
    days.length <= 31
      ? days.map((d) => ({ key: d.date, label: days.length <= 7 ? fmt.dateOnly(d.date, "weekdayShort") : String(Number(d.date.slice(8))), value: d.minutes, tip: `${dayLabel(d.date)}: ${dur(d.minutes)}` }))
      : trend.buckets.map((b) => ({ key: b.start, label: dayLabel(b.start), value: b.studyMinutes, tip: `${dayLabel(b.start)}–${dayLabel(b.end)}: ${dur(b.studyMinutes)}` }));
  const weekdayLabels = Array.from({ length: 7 }, (_, i) => weekdayName(i + 1, locale, "short"));

  const insightText = (ins: Insight) => {
    const p = { ...ins.message.params } as Record<string, string | number>;
    if (typeof p.subjectId === "string") p.subject = subjectName(p.subjectId);
    if (typeof p.period === "string") p.period = st(`common.time.${p.period}`).toLowerCase();
    if (typeof p.type === "string") p.type = st(`tasks.types.${p.type}`);
    return st(`insightsMsg.${ins.kind}`, p);
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <PageHeader
        title={st("analytics.title")}
        description={st("analytics.subtitle")}
        actions={
          <Button asChild variant="outline">
            <Link href="/analytics/grades"><GraduationCap /> {st("grades.title")}</Link>
          </Button>
        }
      />
      <div className="flex flex-wrap items-center gap-3">
        <SegmentedControl
          aria-label={st("analytics.range")}
          value={preset}
          onValueChange={setPreset}
          options={(["today", "week", "month", "term", "custom"] as const).map((p) => ({ value: p, label: st(`analytics.ranges.${p}`), disabled: p === "term" && !currentTerm }))}
        />
        {preset === "custom" ? (
          <div className="flex items-center gap-2">
            <DateInput value={custom.from} max={custom.to} onValueChange={(v) => v && setCustom((c) => ({ ...c, from: v as IsoDate }))} aria-label={st("analytics.from")} />
            <span aria-hidden>–</span>
            <DateInput value={custom.to} min={custom.from} onValueChange={(v) => v && setCustom((c) => ({ ...c, to: v as IsoDate }))} aria-label={st("analytics.to")} />
          </div>
        ) : null}
        <span className="text-small text-foreground-muted">
          {range.from === range.to ? dayLabel(range.from) : `${dayLabel(range.from)} – ${dayLabel(range.to)}`}
        </span>
      </div>

      {nothing ? (
        <Card className="p-8 text-center">
          <p className="font-medium">{st("analytics.emptyTitle")}</p>
          <p className="mt-1 text-small text-foreground-secondary">{st("analytics.emptyBody")}</p>
        </Card>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile icon={<CheckCircle2 className="size-3.5" />} label={st("analytics.stats.completed")} value={summary.tasksCompleted} />
        <StatTile icon={<Clock className="size-3.5" />} label={st("analytics.stats.studyTime")} value={dur(summary.studyMinutes)} hint={st("analytics.stats.avgDaily", { time: dur(summary.averageDailyMinutes) })} />
        <StatTile
          label={st("analytics.stats.onTime")}
          value={summary.onTimeRate === null ? "—" : `${Math.round(summary.onTimeRate * 100)}%`}
          hint={summary.onTimeRate === null ? st("analytics.stats.onTimeNone") : st("analytics.stats.onTimeBase", { count: summary.onTimeBase })}
        />
        <StatTile icon={<TriangleAlert className="size-3.5" />} label={st("analytics.stats.overdue")} value={summary.overdueCount} hint={summary.overdueCount ? st("analytics.stats.overdueHint") : undefined} />
        <StatTile
          icon={<CalendarClock className="size-3.5" />}
          label={st("analytics.stats.upcoming")}
          value={st("common.count.tasks", { count: summary.upcoming.taskCount })}
          hint={st("analytics.stats.upcomingHint", { estimate: dur(summary.upcoming.estimatedMinutes), planned: dur(summary.upcoming.plannedSessionMinutes) })}
        />
        <StatTile label={st("analytics.stats.activeDays")} value={summary.activeDays} hint={st("analytics.stats.activeDaysHint")} />
        <StatTile
          icon={<Hourglass className="size-3.5" />}
          label={st("analytics.stats.accuracy")}
          value={accuracy.ratio === null ? "—" : `${Math.round(accuracy.ratio * 100)}%`}
          hint={accuracy.ratio === null ? st("analytics.stats.accuracyNone") : st("analytics.stats.accuracyHint", { estimated: dur(accuracy.totalEstimated), actual: dur(accuracy.totalActual) })}
        />
        <StatTile
          icon={<GraduationCap className="size-3.5" />}
          label={st("analytics.stats.prep")}
          value={prep.average === null ? "—" : `${prep.average}%`}
          hint={prep.average === null ? st("analytics.stats.prepNone") : st("analytics.stats.prepHint", { count: prep.count })}
        />
      </div>

      <section aria-label={st("analytics.insights")}>
        <Card className="space-y-2 p-5">
          <h2 className="flex items-center gap-2 text-body font-semibold">
            <Lightbulb aria-hidden className="size-4 text-warning" /> {st("analytics.insights")}
          </h2>
          {insights.isError && isProRequired(insights.error) ? (
            <ProUpgradeCard feature="stats" compact />
          ) : insights.isPending ? (
            <p className="text-small text-foreground-muted">{st("common.states.loading")}</p>
          ) : (insights.data?.insights ?? []).length === 0 ? (
            <p className="text-small text-foreground-secondary">{st("analytics.insightsEmpty")}</p>
          ) : (
            <ul className="space-y-2">
              {withContentKeys(insights.data?.insights ?? [], insightText).map(({ key, item: ins }) => (
                <li key={key} className="text-small">
                  {insightText(ins)} <span className="text-caption text-foreground-muted">({st("analytics.basedOn", { count: ins.sampleSize })})</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </section>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <ChartCard
          title={days.length <= 31 ? st("analytics.charts.studyActivity") : st("analytics.charts.studyActivityWeekly")}
          empty={summary.studyMinutes === 0}
          emptyText={st("analytics.charts.noStudy")}
          table={{ columns: [st("analytics.table.date"), st("analytics.table.minutes")], rows: studyBars.map((b) => [b.tip.split(":")[0]!, b.value]) }}
        >
          <BarChart data={studyBars} ariaLabel={st("analytics.charts.studyActivity")} />
        </ChartCard>

        <ChartCard
          title={st("analytics.charts.heatmap", { month: fmt.dateOnly(heat[0]?.date ?? today, "monthYear") })}
          empty={heat.every((c) => c.minutes === 0)}
          emptyText={st("analytics.charts.noStudy")}
          table={{ columns: [st("analytics.table.date"), st("analytics.table.minutes")], rows: heat.filter((c) => c.minutes > 0).map((c) => [dayLabel(c.date), c.minutes]) }}
        >
          <Heatmap
            cells={heat.map((c) => ({ ...c, tip: `${dayLabel(c.date)}: ${dur(c.minutes)}` }))}
            weekdayLabels={[...weekdayLabels.slice(weekStart - 1), ...weekdayLabels.slice(0, weekStart - 1)]}
            weekStart={weekStart}
            ariaLabel={st("analytics.charts.heatmapAria")}
            legend={[st("analytics.less"), st("analytics.more")]}
          />
        </ChartCard>

        <ChartCard
          title={st("analytics.charts.subjects")}
          empty={bySubject.length === 0}
          emptyText={st("analytics.charts.noStudy")}
          table={{ columns: [st("common2.subject"), st("analytics.table.minutes"), "%"], rows: bySubject.map((s) => [subjectName(s.subjectId), s.minutes, Math.round(s.share * 100)]) }}
        >
          <ShareBars
            data={bySubject.slice(0, 8).map((s) => {
              const subj = s.subjectId ? subjectById.get(s.subjectId) : undefined;
              return {
                key: String(s.subjectId),
                label: <SubjectLabel subject={subj} />,
                value: s.minutes,
                share: s.share,
                color: subj ? `var(--color-subject-${hexToColorKey(subj.color, subj.name)})` : "var(--color-foreground-muted)",
                tip: `${dur(s.minutes)} · ${Math.round(s.share * 100)}%`,
              };
            })}
          />
        </ChartCard>

        <ChartCard
          title={st("analytics.charts.workload")}
          description={st("analytics.charts.workloadHint")}
          empty={workload.every((w) => w.dueMinutes === 0 && w.plannedMinutes === 0 && w.dueCount === 0)}
          emptyText={st("analytics.charts.noWorkload")}
          table={{
            columns: [st("analytics.table.date"), st("analytics.table.dueTasks"), st("analytics.table.dueMinutes"), st("analytics.table.planned")],
            rows: workload.map((w) => [dayLabel(w.date), w.dueCount, w.dueMinutes, w.plannedMinutes]),
          }}
        >
          <BarChart
            ariaLabel={st("analytics.charts.workload")}
            legend={[st("analytics.legend.planned"), st("analytics.legend.due")]}
            data={workload.map((w) => ({
              key: w.date,
              label: fmt.dateOnly(w.date, "weekdayShort"),
              value: w.plannedMinutes,
              value2: w.dueMinutes,
              tip: `${dayLabel(w.date)}: ${st("analytics.workloadTip", { planned: dur(w.plannedMinutes), due: dur(w.dueMinutes), count: w.dueCount })}`,
              highlight: w.date === today,
            }))}
          />
        </ChartCard>

        <ChartCard
          title={trend.unit === "day" ? st("analytics.charts.completionDaily") : st("analytics.charts.completionWeekly")}
          empty={trend.buckets.every((b) => b.completed === 0)}
          emptyText={st("analytics.charts.noCompleted")}
          table={{ columns: [st("analytics.table.period"), st("analytics.table.completed"), st("analytics.table.onTime")], rows: trend.buckets.map((b) => [b.start === b.end ? dayLabel(b.start) : `${dayLabel(b.start)}–${dayLabel(b.end)}`, b.completed, b.onTime]) }}
        >
          <BarChart
            ariaLabel={st("analytics.charts.completionDaily")}
            data={trend.buckets.map((b) => ({
              key: b.start,
              label: trend.unit === "day" ? (trend.buckets.length <= 7 ? fmt.dateOnly(b.start, "weekdayShort") : String(Number(b.start.slice(8)))) : dayLabel(b.start),
              value: b.completed,
              tip: st("analytics.completedTip", { period: b.start === b.end ? dayLabel(b.start) : `${dayLabel(b.start)}–${dayLabel(b.end)}`, count: b.completed, onTime: b.onTime }),
            }))}
          />
        </ChartCard>

        {gTrend.length ? (
          <ChartCard
            title={st("analytics.charts.grades")}
            description={st("analytics.charts.gradesHint")}
            table={{ columns: [st("analytics.table.date"), st("analytics.table.grade"), st("analytics.table.running")], rows: gTrend.map((g) => [dayLabel(g.date as IsoDate), g.value, g.runningAverage]) }}
          >
            <LineChart
              min={1}
              max={10}
              ariaLabel={st("analytics.charts.grades")}
              points={gTrend.map((g, i) => ({ key: `${g.date}-${i}`, label: dayLabel(g.date as IsoDate), value: g.value, tip: `${dayLabel(g.date as IsoDate)}: ${g.value} · ${st("analytics.runningAvg", { value: g.runningAverage })}` }))}
            />
          </ChartCard>
        ) : null}

        <ChartCard
          title={st("analytics.charts.accuracy")}
          description={st("analytics.charts.accuracyHint")}
          empty={accuracy.points.length === 0}
          emptyText={st("analytics.charts.noAccuracy")}
          table={{ columns: [st("analytics.table.task"), st("analytics.table.estimated"), st("analytics.table.actual")], rows: accuracy.points.map((p) => [p.title, p.estimated, p.actual]) }}
          className="lg:col-span-2"
        >
          <div className="mb-1 flex gap-4 text-caption text-foreground-secondary">
            <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-foreground-muted/40" />{st("analytics.legend.estimated")}</span>
            <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-primary" />{st("analytics.legend.actual")}</span>
          </div>
          <ul className="space-y-2">
            {accuracy.points.slice(0, 8).map((p) => {
              const max = Math.max(p.estimated, p.actual);
              return (
                <li key={p.taskId} className="grid grid-cols-[minmax(0,1fr)_2fr] items-center gap-3 text-small" title={`${dur(p.estimated)} → ${dur(p.actual)}`}>
                  <span className="truncate">{p.title}</span>
                  <div className="space-y-[2px]">
                    <div className="h-2 rounded-r-[4px] bg-foreground-muted/40" style={{ width: `${(p.estimated / max) * 100}%` }} />
                    <div className="h-2 rounded-r-[4px] bg-primary" style={{ width: `${(p.actual / max) * 100}%` }} />
                  </div>
                </li>
              );
            })}
          </ul>
        </ChartCard>
      </div>
      <InfoNote>{st("analytics.dataNote")}</InfoNote>
    </div>
  );
}
