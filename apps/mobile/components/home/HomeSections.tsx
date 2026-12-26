/**
 * Home dashboard sections (spec §6). Everything is computed from real cached data with the
 * shared planning engine; no placeholder content.
 */
import type { TaskRow } from "@syllo/database";
import { formatDuration } from "@syllo/i18n";
import { explainPriority, type PriorityResult } from "@syllo/planning-engine";
import { router } from "expo-router";
import {
  CalendarPlus,
  ChevronRight,
  Lightbulb,
  ListPlus,
  MapPin,
  PartyPopper,
  Play,
  ScanLine,
  Sparkles,
  Timer,
} from "lucide-react-native";
import { useEffect, type ReactNode } from "react";
import { Pressable, ScrollView, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withDelay, withSequence, withSpring, withTiming } from "react-native-reanimated";

import { TaskCard, dueLabel } from "@/components/tasks/TaskCard";
import { Button, Card, ProgressRing, SubjectDot, Text } from "@/components/ui";
import { useSubjects, useTasks, useTimeZone } from "@/lib/data/hooks";
import { useI18n } from "@/lib/i18n";
import type { CalendarItem } from "@/lib/planning/mappers";
import type { TodayModel } from "@/lib/planning/today";
import { useTheme } from "@/lib/theme/ThemeProvider";
import { hhmm, minutesUntil } from "@/lib/time";
import { radii, subjectVariant, withAlpha } from "@/theme/tokens";
import { withContentKeys } from "@syllo/utils";

export function SectionTitle({ title, action }: { title: string; action?: { label: string; onPress: () => void } }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 8, marginTop: 4 }}>
      <Text variant="h4" style={{ flex: 1 }}>{title}</Text>
      {action ? (
        <Pressable accessibilityRole="button" onPress={action.onPress} hitSlop={8} style={{ flexDirection: "row", alignItems: "center" }}>
          <Text variant="callout" tone="primary">{action.label}</Text>
          <ChevronRight size={16} color="#635BFF" />
        </Pressable>
      ) : null}
    </View>
  );
}

export function useNameResolver() {
  const { byId } = useTasks();
  const subjects = useSubjects();
  return (kind: "subject" | "task" | "event", id: string) =>
    kind === "task" ? byId.get(id)?.title : kind === "subject" ? subjects.byId.get(id)?.name : null;
}

// ── Overview ─────────────────────────────────────────────────────────────────

export function OverviewCard({ model, onStart }: { model: TodayModel; onStart: (taskId: string | null) => void }) {
  const { t, tm, locale } = useI18n();
  const tz = useTimeZone();
  const resolve = useNameResolver();
  const { colors } = useTheme();
  const s = model.summary;
  const lessons = model.timeline.filter((i) => i.kind === "lesson").length;
  const nextTask = s.nextAction.taskId;
  return (
    <Card elevated style={{ gap: 16 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 16 }}>
        <ProgressRing progress={s.progressPercent / 100} size={84} strokeWidth={9} accessibilityLabel={t("common.a11y.progress", { percent: `${Math.round(s.progressPercent)}%` })}>
          <Text variant="h4" tabular>{Math.round(s.progressPercent)}%</Text>
        </ProgressRing>
        <View style={{ flex: 1, gap: 4 }}>
          <Text variant="overline" tone="muted">{t("dashboard.overview.title")}</Text>
          <Text variant="bodyStrong">{tm(s.headline, resolve)}</Text>
          <Text variant="footnote" tone="muted">
            {t("dashboard.overview.lessons", { count: lessons })} · {t("dashboard.overview.tasksDue", { count: s.remainingCount })}
          </Text>
          {s.remainingMinutes > 0 ? (
            <Text variant="footnote" tone={s.prediction.fitsToday ? "muted" : "warning"} tabular>
              {s.prediction.finishAt
                ? t("mobile.home.predictedFinish", { time: hhmm(s.prediction.finishAt, tz) })
                : t("dashboard.overview.workload.overloaded")}
              {" · "}
              {formatDuration(s.remainingMinutes, locale)}
            </Text>
          ) : null}
        </View>
      </View>
      {s.nextAction.kind !== "all_done" ? (
        <View style={{ gap: 8 }}>
          <Text variant="footnote" tone="muted">{t("dashboard.overview.nextUp")}: {tm(s.nextAction.message, resolve)}</Text>
          <Button title={t("mobile.home.startStudying")} icon={Play} haptic="press" onPress={() => onStart(nextTask)} fullWidth />
        </View>
      ) : null}
      {!s.prediction.fitsToday && s.prediction.overflowMinutes > 0 ? (
        <View style={{ padding: 10, borderRadius: radii.md, backgroundColor: colors.warningSoft }}>
          <Text variant="footnote" style={{ color: colors.warningText }}>
            {t("mobile.home.overflow", { duration: formatDuration(s.prediction.overflowMinutes, locale) })}
          </Text>
        </View>
      ) : null}
    </Card>
  );
}

// ── Recommendation ──────────────────────────────────────────────────────────

export function RecommendationCard({
  model,
  onStart,
  onAdjust,
  onRemind,
  onExplain,
}: {
  model: TodayModel;
  onStart: (taskId: string) => void;
  onAdjust: () => void;
  onRemind: (taskId: string) => void;
  onExplain: (taskId: string) => void;
}) {
  const { t, tm, locale } = useI18n();
  const resolve = useNameResolver();
  const { colors } = useTheme();
  const rec = model.summary.recommendation;
  if (!rec) return null;
  return (
    <Card style={{ gap: 12, borderColor: withAlpha(colors.ai, 0.45), backgroundColor: colors.aiSoft }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Sparkles size={16} color={colors.aiText} />
        <Text variant="overline" style={{ color: colors.aiText }}>{t("dashboard.recommendation.title")}</Text>
      </View>
      <Text variant="bodyStrong">{tm(rec.message, resolve)}</Text>
      <Text variant="footnote" tone="muted">{t("dashboard.recommendation.estimated", { duration: formatDuration(rec.minutes, locale) })}</Text>
      <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
        <Button title={t("dashboard.recommendation.startNow")} icon={Play} size="sm" onPress={() => onStart(rec.taskId)} />
        <Button title={t("dashboard.recommendation.adjustPlan")} variant="secondary" size="sm" onPress={onAdjust} />
        <Button title={t("dashboard.recommendation.remindLater")} variant="secondary" size="sm" onPress={() => onRemind(rec.taskId)} />
        <Button title={t("dashboard.recommendation.explain")} variant="ghost" size="sm" onPress={() => onExplain(rec.taskId)} />
      </View>
    </Card>
  );
}

export function PriorityExplanation({ result }: { result: PriorityResult }) {
  const { t, tm } = useI18n();
  const resolve = useNameResolver();
  const ex = explainPriority(result);
  return (
    <View style={{ gap: 10 }}>
      <Text variant="title3">{t("priority.explanationTitle")}</Text>
      <Text variant="bodyStrong">{tm(ex.headline, resolve)}</Text>
      {withContentKeys(ex.reasons, (r) => tm(r, resolve)).map(({ key, item: r }) => (
        <Text key={key} variant="body" tone="muted">• {tm(r, resolve)}</Text>
      ))}
      <Text variant="caption" tone="subtle">{t(result.isManual ? "priority.manual" : "priority.automatic")}</Text>
    </View>
  );
}

// ── Priorities ──────────────────────────────────────────────────────────────

export function PrioritiesSection({ tasks }: { tasks: TaskRow[] }) {
  const { t } = useI18n();
  return (
    <View>
      <SectionTitle title={t("dashboard.priorities.title")} action={{ label: t("common.actions.seeAll"), onPress: () => router.push("/tasks") }} />
      {tasks.length === 0 ? (
        <Card><Text variant="body" tone="muted">{t("dashboard.priorities.empty")}</Text></Card>
      ) : (
        <View style={{ gap: 8 }}>
          {tasks.map((task) => (
            <TaskCard key={task.id} task={task} />
          ))}
          <Text variant="caption" tone="subtle" align="center">{t("mobile.home.swipeHint")}</Text>
        </View>
      )}
    </View>
  );
}

// ── Next lesson ─────────────────────────────────────────────────────────────

export function NextLessonCard({ current, next, now }: { current: CalendarItem | null; next: CalendarItem | null; now: Date }) {
  const { t, intlLocale } = useI18n();
  const tz = useTimeZone();
  const { scheme } = useTheme();
  const subjects = useSubjects();
  const item = current ?? next;
  return (
    <View>
      <SectionTitle title={t("dashboard.nextLesson.title")} />
      <Card style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
        {item ? (
          <>
            <View style={{ width: 6, alignSelf: "stretch", borderRadius: 3, backgroundColor: subjectVariant(item.subjectId ? subjects.byId.get(item.subjectId)?.color : null, scheme, item.title).solid }} />
            <View style={{ flex: 1, gap: 3 }}>
              <Text variant="bodyStrong">{item.title}</Text>
              <Text variant="footnote" tone="muted" tabular>
                {t("common.time.timeRange", { start: hhmm(item.start, tz, intlLocale), end: hhmm(item.end, tz, intlLocale) })}
                {item.room ? ` · ${t("dashboard.nextLesson.room", { room: item.room })}` : ""}
              </Text>
            </View>
            <View style={{ alignItems: "flex-end" }}>
              <Text variant="callout" tone="primary" tabular>
                {current ? t("dashboard.nextLesson.now") : t("dashboard.nextLesson.inMinutes", { minutes: minutesUntil(item.start, now) })}
              </Text>
              {item.room ? <MapPin size={14} color="#78859F" /> : null}
            </View>
          </>
        ) : (
          <Text variant="body" tone="muted">{t("dashboard.nextLesson.noMore")}</Text>
        )}
      </Card>
    </View>
  );
}

// ── Upcoming assessments ────────────────────────────────────────────────────

export function AssessmentsRow({ tasks, model }: { tasks: TaskRow[]; model: TodayModel }) {
  const { t, locale } = useI18n();
  const tz = useTimeZone();
  const { colors, scheme } = useTheme();
  const subjects = useSubjects();
  return (
    <View>
      <SectionTitle title={t("dashboard.assessments.title")} />
      {tasks.length === 0 ? (
        <Card><Text variant="body" tone="muted">{t("dashboard.assessments.empty")}</Text></Card>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingRight: 20 }}>
          {tasks.map((a) => {
            const subj = a.subject_id ? subjects.byId.get(a.subject_id) : undefined;
            const v = subjectVariant(subj?.color, scheme, subj?.name ?? a.title);
            const pr = model.priorityById.get(a.id);
            return (
              <Pressable
                key={a.id}
                accessibilityRole="button"
                onPress={() => router.push({ pathname: "/tasks/[id]", params: { id: a.id } })}
                style={{ width: 168, padding: 14, borderRadius: radii.lg, backgroundColor: v.soft, borderWidth: 1, borderColor: withAlpha(v.solid, 0.35), gap: 6 }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                  <SubjectDot color={v.solid} size={8} />
                  <Text variant="caption" style={{ color: v.text }} numberOfLines={1}>{subj?.name ?? t(`tasks.types.${a.task_type}`)}</Text>
                </View>
                <Text variant="bodyStrong" numberOfLines={2}>{a.title}</Text>
                <Text variant="footnote" style={{ color: v.text }}>{dueLabel(a, locale, tz, t)}</Text>
                {pr ? (
                  <Text variant="caption" tone="muted">{t("dashboard.assessments.readiness", { percent: `${Math.round((1 - (pr.factors.find((f) => f.name === "preparationProgress")?.value ?? 1)) * 100)}%` })}</Text>
                ) : null}
              </Pressable>
            );
          })}
          <View style={{ width: 1, backgroundColor: colors.border }} />
        </ScrollView>
      )}
    </View>
  );
}

// ── Timeline ────────────────────────────────────────────────────────────────

export function TimelineSection({ items, now }: { items: CalendarItem[]; now: Date }) {
  const { t, intlLocale } = useI18n();
  const tz = useTimeZone();
  const { colors, scheme } = useTheme();
  const subjects = useSubjects();
  const upcoming = items.filter((i) => i.end > now && !i.allDay);
  const nowIndex = upcoming.findIndex((i) => i.start > now);
  return (
    <View>
      <SectionTitle title={t("dashboard.timeline.title")} action={{ label: t("nav.calendar"), onPress: () => router.push("/calendar") }} />
      <Card style={{ gap: 0, paddingVertical: 8 }}>
        {upcoming.length === 0 ? <Text variant="body" tone="muted" style={{ paddingVertical: 8 }}>{t("dashboard.timeline.empty")}</Text> : null}
        {upcoming.map((i, idx) => {
          const color = i.kind === "session" ? colors.primary : i.kind === "deadline" ? colors.urgent : subjectVariant(i.subjectId ? subjects.byId.get(i.subjectId)?.color : i.color, scheme, i.title).solid;
          const running = i.start <= now && i.end > now;
          return (
            <View key={i.id}>
              {idx === (nowIndex === -1 ? upcoming.length : nowIndex) && !running ? <NowLine /> : null}
              <View style={{ flexDirection: "row", gap: 12, paddingVertical: 8, alignItems: "center" }}>
                <Text variant="caption" tone="muted" tabular style={{ width: 44 }}>{hhmm(i.start, tz, intlLocale)}</Text>
                <View style={{ width: 4, alignSelf: "stretch", minHeight: 28, borderRadius: 2, backgroundColor: color }} />
                <View style={{ flex: 1 }}>
                  <Text variant="callout" numberOfLines={1}>{i.title || t(`mobile.calendar.kind.${i.kind}`)}</Text>
                  <Text variant="caption" tone="muted">{t(`mobile.calendar.kind.${i.kind}`)}{running ? ` · ${t("dashboard.timeline.now")}` : ""}</Text>
                </View>
              </View>
            </View>
          );
        })}
        {nowIndex === -1 && upcoming.length > 0 && !upcoming.some((i) => i.start <= now) ? <NowLine /> : null}
      </Card>
    </View>
  );
}

function NowLine() {
  const { t } = useI18n();
  const { colors } = useTheme();
  return (
    <View accessibilityLabel={t("dashboard.timeline.now")} style={{ flexDirection: "row", alignItems: "center", gap: 6, marginVertical: 2 }}>
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.urgent }} />
      <View style={{ flex: 1, height: 1.5, backgroundColor: colors.urgent }} />
      <Text variant="caption" style={{ color: colors.urgentText }}>{t("dashboard.timeline.now")}</Text>
    </View>
  );
}

// ── Quick actions ───────────────────────────────────────────────────────────

export function QuickActions({ onAddTask, onPlan }: { onAddTask: () => void; onPlan: () => void }) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const actions: { icon: typeof ListPlus; label: string; onPress: () => void }[] = [
    { icon: ListPlus, label: t("dashboard.quickActions.addTask"), onPress: onAddTask },
    { icon: CalendarPlus, label: t("dashboard.quickActions.addEvent"), onPress: () => router.push("/calendar/new") },
    { icon: ScanLine, label: t("dashboard.quickActions.import"), onPress: () => router.push("/import") },
    { icon: Sparkles, label: t("dashboard.quickActions.askAi"), onPress: () => router.push("/assistant") },
    { icon: Timer, label: t("dashboard.quickActions.startFocus"), onPress: () => router.push("/focus") },
    { icon: Lightbulb, label: t("dashboard.quickActions.planWeek"), onPress: onPlan },
  ];
  return (
    <View>
      <SectionTitle title={t("dashboard.quickActions.title")} />
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
        {actions.map((a) => (
          <Pressable
            key={a.label}
            accessibilityRole="button"
            accessibilityLabel={a.label}
            onPress={a.onPress}
            style={({ pressed }) => ({ width: "31%", flexGrow: 1, padding: 12, gap: 8, borderRadius: radii.lg, backgroundColor: pressed ? colors.hover : colors.card, borderWidth: 1, borderColor: colors.border })}
          >
            <a.icon size={20} color={colors.primary} />
            <Text variant="caption" numberOfLines={2}>{a.label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

// ── Celebration ─────────────────────────────────────────────────────────────

export function AllDoneCelebration({ completed, evening }: { completed: number; evening: boolean }) {
  const { t } = useI18n();
  const { colors, reducedMotion } = useTheme();
  const scale = useSharedValue(reducedMotion ? 1 : 0.6);
  const rotate = useSharedValue(0);
  useEffect(() => {
    if (reducedMotion) return;
    scale.value = withSpring(1, { damping: 9, stiffness: 180 });
    rotate.value = withDelay(200, withSequence(withTiming(-12, { duration: 120 }), withTiming(10, { duration: 140 }), withTiming(0, { duration: 160 })));
  }, [reducedMotion, scale, rotate]);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }, { rotate: `${rotate.value}deg` }] }));
  return (
    <Card style={{ alignItems: "center", gap: 10, paddingVertical: 24, backgroundColor: colors.successSoft, borderColor: withAlpha(colors.success, 0.4) }}>
      <Animated.View style={style}>
        <PartyPopper size={44} color={colors.successText} />
      </Animated.View>
      <Text variant="title3" align="center">{t("dashboard.completion.title")}</Text>
      <Text variant="body" tone="muted" align="center">{t(evening ? "dashboard.completion.eveningSubtitle" : "dashboard.completion.daySubtitle")}</Text>
      {completed > 0 ? <Text variant="footnote" style={{ color: colors.successText }}>{t("dashboard.completion.tasksCompleted", { count: completed })}</Text> : null}
    </Card>
  );
}

export function SectionShell({ children }: { children: ReactNode }) {
  return <View>{children}</View>;
}
