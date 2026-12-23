/** Assignments: views (today … by subject / by priority), search, swipe actions, quick add. */
import { computePriorities } from "@syllo/planning-engine";
import { ListChecks, Plus, Search } from "lucide-react-native";
import { useMemo, useState } from "react";
import { TextInput, View } from "react-native";

import { ApiStateNotice } from "@/components/common/ApiStateNotice";
import { ChipRow } from "@/components/common/Chips";
import { Screen } from "@/components/layout/Screen";
import { ScreenHeader } from "@/components/layout/ScreenHeader";
import { useQuickAdd } from "@/components/quick-add/QuickAddProvider";
import { SyncStatusPill } from "@/components/SyncStatusPill";
import { TaskCard } from "@/components/tasks/TaskCard";
import { EmptyState, OfflineBanner, SkeletonCard, SubjectDot, Text } from "@/components/ui";
import { usePreferences, useSubjects, useSubtasks, useTasks, useTimeZone } from "@/lib/data/hooks";
import { useT } from "@/lib/i18n";
import { taskToEngine } from "@/lib/planning/mappers";
import { filterTasks, groupTasks, MOBILE_TASK_VIEWS, type MobileTaskView } from "@/lib/tasks/views";
import { useTheme } from "@/lib/theme/ThemeProvider";
import { radii, subjectVariant, typeScale } from "@/theme/tokens";

const VIEW_LABEL: Record<MobileTaskView, string> = {
  today: "tasks.views.today",
  tomorrow: "tasks.views.tomorrow",
  upcoming: "tasks.views.upcoming",
  overdue: "tasks.views.overdue",
  week: "tasks.views.thisWeek",
  all: "tasks.views.all",
  completed: "tasks.views.completed",
  archived: "tasks.views.archived",
  bySubject: "tasks.views.bySubject",
  byPriority: "tasks.views.byPriority",
};

export default function Tasks() {
  const t = useT();
  const { colors, scheme } = useTheme();
  const tz = useTimeZone();
  const { open } = useQuickAdd();
  const tasksQ = useTasks();
  const subtasks = useSubtasks();
  const subjects = useSubjects();
  const prefs = usePreferences();
  const [view, setView] = useState<MobileTaskView>("all");
  const [query, setQuery] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  const priorities = useMemo(() => {
    const list = computePriorities(tasksQ.tasks.map((x) => taskToEngine(x, subtasks.byTask.get(x.id) ?? [])), { now: new Date(), timezone: tz });
    return new Map(list.map((p) => [p.taskId, p] as const));
  }, [tasksQ.tasks, subtasks.byTask, tz]);

  const filtered = useMemo(
    () => filterTasks(tasksQ.tasks, view, { timeZone: tz, now: new Date(), query, weekStart: prefs.data?.week_start }),
    [tasksQ.tasks, view, tz, query, prefs.data?.week_start],
  );
  const groups = useMemo(() => groupTasks(filtered, view, priorities), [filtered, view, priorities]);

  return (
    <Screen
      withTabBar
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        void Promise.all([tasksQ.refresh(), subtasks.refresh()]).finally(() => setRefreshing(false));
      }}
    >
      <ScreenHeader title={t("nav.tasks")} right={<SyncStatusPill />} />
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, borderRadius: radii.md, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
        <Search size={18} color={colors.textMuted} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder={t("common.actions.search")}
          placeholderTextColor={colors.textSubtle}
          accessibilityLabel={t("common.a11y.search")}
          style={[typeScale.body, { flex: 1, color: colors.text, paddingVertical: 12 }]}
        />
      </View>
      <ChipRow value={view} onChange={setView} options={MOBILE_TASK_VIEWS.map((v) => ({ value: v, label: t(VIEW_LABEL[v]) }))} />
      <OfflineBanner />
      {tasksQ.loading && tasksQ.tasks.length === 0 ? (
        <>
          <SkeletonCard />
          <SkeletonCard />
        </>
      ) : tasksQ.error && !tasksQ.data ? (
        <ApiStateNotice error={tasksQ.error} onRetry={() => void tasksQ.refresh()} />
      ) : filtered.length === 0 ? (
        <EmptyState icon={ListChecks} title={t("mobile.tasks.emptyTitle")} body={t(query ? "mobile.tasks.noMatches" : "mobile.tasks.emptyBody")} action={{ label: t("tasks.actions.add"), onPress: () => open(), icon: Plus }} />
      ) : (
        groups.map((g) => {
          const subject = view === "bySubject" && g.key !== "none" ? subjects.byId.get(g.key) : undefined;
          return (
            <View key={g.key} style={{ gap: 8 }}>
              {view === "bySubject" || view === "byPriority" ? (
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 6 }}>
                  {subject ? <SubjectDot color={subjectVariant(subject.color, scheme, subject.name).solid} /> : null}
                  <Text variant="h4">
                    {view === "byPriority" ? t(`priority.levels.${g.key}`) : subject?.name ?? t("mobile.tasks.noSubject")}
                  </Text>
                  <Text variant="caption" tone="muted">{g.tasks.length}</Text>
                </View>
              ) : null}
              {g.tasks.map((task) => (
                <TaskCard key={task.id} task={task} />
              ))}
            </View>
          );
        })
      )}
    </Screen>
  );
}
