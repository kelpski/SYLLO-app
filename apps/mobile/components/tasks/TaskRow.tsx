import { View } from "react-native";

import { PriorityBadge, Text } from "@/components/ui";
import { addDays, toLocalISODate } from "@/lib/dates";
import { useI18n } from "@/lib/i18n";
import type { LocalTask } from "@/lib/tasks/localTasks";
import { useTheme } from "@/lib/theme/ThemeProvider";

/** Read-only task row for the stage-1 lists (completion/editing arrive with the task detail in stage 2). */
export function TaskRow({ task }: { task: LocalTask }) {
  const { t, intlLocale } = useI18n();
  const { colors } = useTheme();
  const today = toLocalISODate(new Date());
  const tomorrow = toLocalISODate(addDays(new Date(), 1));
  const due = !task.due_date
    ? t("tasks.noDate")
    : task.due_date === today
      ? t("tasks.dueToday")
      : task.due_date === tomorrow
        ? t("tasks.dueTomorrow")
        : t("tasks.dueOn", {
            date: new Date(`${task.due_date}T12:00:00`).toLocaleDateString(intlLocale, { weekday: "short", day: "numeric", month: "short" }),
          });

  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12 }}>
      <View style={{ width: 4, alignSelf: "stretch", borderRadius: 2, backgroundColor: task._conflict ? colors.warning : colors.primary, opacity: task.status === "completed" ? 0.3 : 1 }} />
      <View style={{ flex: 1, gap: 4 }}>
        <Text
          variant="bodyStrong"
          numberOfLines={2}
          style={task.status === "completed" ? { textDecorationLine: "line-through", opacity: 0.6 } : undefined}
        >
          {task.title}
        </Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <Text variant="footnote" tone="muted" tabular>
            {due}
          </Text>
          {task._conflict ? (
            <Text variant="caption" tone="warning">
              {t("tasks.conflict")}
            </Text>
          ) : task._pending ? (
            <Text variant="caption" tone="subtle">
              {t("tasks.notSynced")}
            </Text>
          ) : null}
        </View>
      </View>
      {task.priority_level ? <PriorityBadge level={task.priority_level} compact /> : null}
    </View>
  );
}
