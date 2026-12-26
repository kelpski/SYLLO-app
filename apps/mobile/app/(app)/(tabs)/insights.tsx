/**
 * Insights from real data only: completions and focus time (charts), on-time rate, streak,
 * workload forecast (planning engine), study time by subject, learning insights (shown by the
 * engine only with enough history), grades with weighted averages and the grade simulator.
 */
import type { GradeRow } from "@syllo/database";
import { formatDuration, formatPercent } from "@syllo/i18n";
import { forecastWorkload, generateInsights, requiredGradeForTarget, simulateAverage, weightedAverage, type GradeEntry } from "@syllo/planning-engine";
import { ChartColumn, Plus } from "lucide-react-native";
import { useMemo, useState } from "react";
import { View, useWindowDimensions } from "react-native";

import { ChipRow } from "@/components/common/Chips";
import { BarChart } from "@/components/insights/BarChart";
import { Screen } from "@/components/layout/Screen";
import { ScreenHeader } from "@/components/layout/ScreenHeader";
import { useNameResolver } from "@/components/home/HomeSections";
import { Button, Card, EmptyState, SkeletonCard, SubjectDot, Text, useToast } from "@/components/ui";
import { useAvailability, useGrades, usePreferences, useSessionHistory, useSessions, useSubjects, useSubtasks, useTasks, useTimeZone, useToday } from "@/lib/data/hooks";
import { useBilling } from "@/lib/billing/BillingProvider";
import { newId } from "@/lib/data/mutations";
import { computeInsightStats } from "@/lib/insights/stats";
import { useI18n } from "@/lib/i18n";
import { useSyncEngine } from "@/lib/offline/OfflineProvider";
import { itemsToEngineEvents, preferencesToEngine, sessionToEngine, taskToEngine } from "@/lib/planning/mappers";
import { useCalendarItems } from "@/lib/planning/useTodayData";
import { useTheme } from "@/lib/theme/ThemeProvider";
import { subjectVariant } from "@/theme/tokens";
import { withContentKeys } from "@syllo/utils";

const toEntry = (g: GradeRow): GradeEntry | null =>
  g.value == null || (g.grading_system !== "lv_10" && g.grading_system !== "percentage")
    ? null
    : { id: g.id, value: g.value, scale: g.grading_system, weight: g.weight ?? 1, kind: g.category === "formative" ? "formative" : "summative", termId: g.term_id };

export default function Insights() {
  const { t, tm, locale, intlLocale } = useI18n();
  const { colors, scheme } = useTheme();
  const { width } = useWindowDimensions();
  const tz = useTimeZone();
  const today = useToday();
  const resolve = useNameResolver();
  const tasksQ = useTasks();
  const subtasks = useSubtasks();
  const history = useSessionHistory();
  const subjects = useSubjects();
  const grades = useGrades();
  const prefs = usePreferences();
  const availability = useAvailability();
  const upcoming = useCalendarItems(today, 7);
  const upcomingSessions = useSessions(today, 7);
  const billing = useBilling();

  const stats = useMemo(() => computeInsightStats({ now: new Date(), timeZone: tz, tasks: tasksQ.tasks, sessions: history.data ?? [] }), [tasksQ.tasks, history.data, tz]);
  const workload = useMemo(
    () =>
      forecastWorkload({
        now: new Date(),
        tasks: tasksQ.tasks.map((x) => taskToEngine(x, subtasks.byTask.get(x.id) ?? [])),
        events: itemsToEngineEvents(upcoming.items),
        sessions: upcomingSessions.sessions.map((s) => ({ ...sessionToEngine(s), fixed: !s.is_flexible, status: s.status })),
        preferences: preferencesToEngine(prefs.data, availability.data ?? [], tz),
        days: 7,
      }),
    [tasksQ.tasks, subtasks.byTask, upcoming.items, upcomingSessions.sessions, prefs.data, availability.data, tz],
  );
  const learning = useMemo(
    () =>
      generateInsights({
        now: new Date(),
        timezone: tz,
        tasks: tasksQ.tasks.map((x) => ({ id: x.id, subjectId: x.subject_id, type: x.task_type, estimatedMinutes: x.estimated_minutes, actualMinutes: x.actual_minutes, completedAt: x.completed_at ? new Date(x.completed_at) : null })),
        sessions: (history.data ?? []).map((s) => ({ id: s.id, taskId: s.task_id, start: new Date(s.starts_at), end: new Date(s.ends_at), status: s.status })),
      }),
    [tasksQ.tasks, history.data, tz],
  );

  const chartWidth = width - 72;
  const dayLabel = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString(intlLocale, { day: "numeric", month: "numeric", timeZone: "UTC" });

  return (
    <Screen withTabBar onRefresh={() => void Promise.all([tasksQ.refresh(), history.refresh(), grades.refresh()])} refreshing={false}>
      <ScreenHeader title={t("insights.title")} />
      {(tasksQ.loading || history.loading) && !tasksQ.data ? (
        <SkeletonCard />
      ) : !stats.hasEnoughData ? (
        <EmptyState icon={ChartColumn} title={t("insights.empty")} body={t("mobile.insights.howToStart")} />
      ) : (
        <>
          <View style={{ flexDirection: "row", gap: 10 }}>
            <Stat label={t("insights.cards.completed")} value={String(stats.completedThisWeek)} hint={stats.completedLastWeek ? (stats.completedThisWeek === stats.completedLastWeek ? t("insights.trend.same") : t(stats.completedThisWeek > stats.completedLastWeek ? "insights.trend.up" : "insights.trend.down", { percent: formatPercent(Math.abs(stats.completedThisWeek - stats.completedLastWeek) / stats.completedLastWeek, locale) })) : t("insights.period.week")} />
            <Stat label={t("insights.cards.onTime")} value={stats.onTimeRate == null ? "—" : formatPercent(stats.onTimeRate, locale)} />
          </View>
          <View style={{ flexDirection: "row", gap: 10 }}>
            <Stat label={t("insights.cards.focusTime")} value={formatDuration(stats.focusMinutesThisWeek, locale)} hint={t("insights.period.week")} />
            <Stat label={t("insights.cards.streak")} value={t("insights.streakDays", { count: stats.streakDays })} />
          </View>
          <Card style={{ gap: 8 }}>
            <Text variant="h4">{t("insights.cards.completed")}</Text>
            <BarChart width={chartWidth} label={t("insights.cards.completed")} data={stats.days.map((d) => ({ label: dayLabel(d.date), value: d.completed }))} />
          </Card>
          <Card style={{ gap: 8 }}>
            <Text variant="h4">{t("insights.cards.focusTime")}</Text>
            <BarChart width={chartWidth} color={colors.ai} label={t("insights.cards.focusTime")} data={stats.days.map((d) => ({ label: dayLabel(d.date), value: d.focusMinutes }))} />
          </Card>
          {stats.focusBySubject.length ? (
            <Card style={{ gap: 8 }}>
              <Text variant="h4">{t("insights.studyBySubject")}</Text>
              {stats.focusBySubject.map((s) => {
                const subj = subjects.byId.get(s.subjectId);
                return (
                  <View key={s.subjectId} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <SubjectDot color={subjectVariant(subj?.color, scheme, subj?.name ?? "").solid} />
                    <Text variant="callout" style={{ flex: 1 }}>{subj?.name ?? t("mobile.tasks.noSubject")}</Text>
                    <Text variant="callout" tabular>{formatDuration(s.minutes, locale)}</Text>
                  </View>
                );
              })}
            </Card>
          ) : null}
          {learning.length ? (
            <Card style={{ gap: 8, backgroundColor: colors.aiSoft }}>
              <Text variant="h4">{t("mobile.insights.learning")}</Text>
              {billing.gateFor("stats") === "allowed" ? (
                withContentKeys(learning.slice(0, 5), (i) => tm(i.message, resolve)).map(({ key, item: i }) => <Text key={key} variant="body">• {tm(i.message, resolve)}</Text>)
              ) : (
                <>
                  <Text variant="body" tone="muted">{t("mobile.billing.insightsTeaser", { count: learning.length })}</Text>
                  <Button title={t("subscription.upgrade")} size="sm" variant="secondary" onPress={() => billing.requestUpgrade("stats")} />
                </>
              )}
            </Card>
          ) : null}
        </>
      )}
      <Card style={{ gap: 8 }}>
        <Text variant="h4">{t("planning.workload.forecast")}</Text>
        <BarChart width={chartWidth} color={colors.warning} label={t("planning.workload.title")} data={workload.days.map((d) => ({ label: dayLabel(d.date), value: d.plannedMinutes }))} />
        {workload.highPressureDays.length ? <Text variant="footnote" tone="warning">{t("insights.messages.busyWeekAhead")}</Text> : null}
        {withContentKeys(workload.suggestions.slice(0, 2), (s) => tm(s.message, resolve)).map(({ key, item: s }) => <Text key={key} variant="footnote" tone="muted">• {tm(s.message, resolve)}</Text>)}
      </Card>
      <GradesSection grades={grades.data ?? []} loading={grades.loading} />
    </Screen>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card style={{ flex: 1, gap: 4 }}>
      <Text variant="caption" tone="muted">{label}</Text>
      <Text variant="h3" tabular>{value}</Text>
      {hint ? <Text variant="caption" tone="subtle">{hint}</Text> : null}
    </Card>
  );
}

function GradesSection({ grades, loading }: { grades: GradeRow[]; loading: boolean }) {
  const { t, locale } = useI18n();
  const { gateFor, requestUpgrade } = useBilling();
  const gateSim = gateFor("gradeSimulation");
  const { scheme } = useTheme();
  const subjects = useSubjects();
  const engine = useSyncEngine();
  const toast = useToast();
  const today = useToday();
  const [subjectId, setSubjectId] = useState<string | null>(null);
  const [newGrade, setNewGrade] = useState<number | null>(null);
  const [hypo, setHypo] = useState<number | null>(null);
  const [target, setTarget] = useState<number | null>(null);

  const bySubject = useMemo(() => {
    const m = new Map<string, GradeEntry[]>();
    for (const g of grades) {
      const e = toEntry(g);
      if (e) m.set(g.subject_id, [...(m.get(g.subject_id) ?? []), e]);
    }
    return m;
  }, [grades]);
  const selected = subjectId ? bySubject.get(subjectId) ?? [] : [];
  const sim = hypo != null ? simulateAverage(selected, [{ id: "h", value: hypo, scale: "lv_10" }]) : null;
  const need = target != null ? requiredGradeForTarget(target, selected, [{ weight: 1 }]) : null;

  const add = async () => {
    if (!engine || !subjectId || newGrade == null) return;
    await engine.enqueue({ entity: "grade", entityId: newId(), op: "create", payload: { subject_id: subjectId, value: newGrade, grading_system: "lv_10", graded_on: today, source: "manual" } });
    setNewGrade(null);
    toast.show({ message: t("common.states.saved"), tone: "success" });
  };

  return (
    <Card style={{ gap: 10 }}>
      <Text variant="h4">{t("grades.title")}</Text>
      <Text variant="caption" tone="subtle">{t("grades.privacyNote")}</Text>
      {loading ? null : bySubject.size === 0 ? <Text variant="body" tone="muted">{t("grades.empty")}</Text> : null}
      {[...bySubject.entries()].map(([sid, list]) => {
        const s = subjects.byId.get(sid);
        const avg = weightedAverage(list);
        return (
          <View key={sid} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <SubjectDot color={subjectVariant(s?.color, scheme, s?.name ?? "").solid} />
            <Text variant="callout" style={{ flex: 1 }}>{s?.name ?? ""}</Text>
            <Text variant="callout" tabular>{avg.average?.toLocaleString(locale === "lv" ? "lv-LV" : "en-GB") ?? "—"}</Text>
          </View>
        );
      })}
      {(subjects.data ?? []).length ? (
        <>
          <Text variant="footnote" tone="muted">{t("mobile.grades.subject")}</Text>
          <ChipRow value={subjectId} onChange={setSubjectId} options={(subjects.data ?? []).map((s) => ({ value: s.id, label: s.short_name ?? s.name }))} />
        </>
      ) : null}
      {subjectId ? (
        <>
          <Text variant="footnote" tone="muted">{t("grades.addGrade")}</Text>
          <ChipRow value={newGrade} onChange={setNewGrade} options={[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((g) => ({ value: g, label: String(g) }))} />
          <Button title={t("grades.addGrade")} icon={Plus} size="sm" variant="secondary" disabled={newGrade == null} onPress={() => void add()} />
          <Text variant="h4">{t("grades.simulator.title")}</Text>
          {gateSim !== "allowed" ? (
            <Button title={t("subscription.upgrade")} size="sm" variant="secondary" onPress={() => requestUpgrade("gradeSimulation")} />
          ) : null}
          <Text variant="footnote" tone="muted">{t("grades.simulator.description")}</Text>
          {gateSim === "allowed" ? (
            <>
          <ChipRow value={hypo} onChange={setHypo} options={[null, 4, 5, 6, 7, 8, 9, 10].map((g) => ({ value: g, label: g == null ? t("common.states.none") : String(g) }))} />
          {sim?.projected.average != null ? <Text variant="body">{t("grades.simulator.projected")}: {sim.projected.average}</Text> : null}
          <Text variant="footnote" tone="muted">{t("mobile.grades.target")}</Text>
          <ChipRow value={target} onChange={setTarget} options={[null, 6, 7, 8, 9, 10].map((g) => ({ value: g, label: g == null ? t("common.states.none") : String(g) }))} />
          {need && target != null ? (
            <Text variant="body">
              {need.alreadyAchieved ? t("mobile.grades.alreadyThere") : need.achievable && need.requiredGrade != null ? t("grades.simulator.needed", { grade: need.requiredGrade, target }) : t("grades.simulator.unreachable", { target })}
            </Text>
          ) : null}
            </>
          ) : null}
          <Text variant="caption" tone="subtle">{t("grades.simulator.disclaimer")}</Text>
        </>
      ) : null}
    </Card>
  );
}
