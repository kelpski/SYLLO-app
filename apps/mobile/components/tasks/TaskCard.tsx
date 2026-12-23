/**
 * Swipeable task row: swipe right → complete (animated check + Undo), swipe left → postpone to
 * tomorrow. Tap opens the detail screen. Buttons in the revealed panels are tappable too, so
 * the actions work without precise gestures (and with screen readers via accessibilityActions).
 */
import type { TaskRow } from "@syllo/database";
import { formatRelativeDay } from "@syllo/i18n";
import { router } from "expo-router";
import { CalendarClock, Check, CloudOff, TriangleExclamationPoint } from "lucide-react-native";
import { useRef } from "react";
import { Pressable, View } from "react-native";
import ReanimatedSwipeable, { SwipeDirection, type SwipeableMethods } from "react-native-gesture-handler/ReanimatedSwipeable";

import { Checkbox, PriorityBadge, SubjectDot, Text } from "@/components/ui";
import { useSubjects, useTimeZone, useToday } from "@/lib/data/hooks";
import { displayPriority } from "@/lib/tasks/displayPriority";
import { useI18n } from "@/lib/i18n";
import { useTaskActions } from "@/lib/tasks/useTaskActions";
import { useTheme } from "@/lib/theme/ThemeProvider";
import { radii, subjectVariant } from "@/theme/tokens";

type Task = TaskRow & { _pending?: boolean; _conflict?: boolean };

export function dueLabel(task: Pick<TaskRow, "due_date" | "due_time">, locale: "en" | "lv", tz: string, t: (k: string, p?: Record<string, string | number>) => string) {
  if (!task.due_date) return t("common.time.noDate");
  const rel = formatRelativeDay(new Date(`${task.due_date}T12:00:00Z`), locale, { now: new Date(), timeZone: tz });
  return task.due_time ? `${rel} · ${task.due_time.slice(0, 5)}` : rel;
}

export function TaskCard({ task, swipeable = true, compact }: { task: Task; swipeable?: boolean; compact?: boolean }) {
  const { t, locale } = useI18n();
  const tz = useTimeZone();
  const { colors, scheme } = useTheme();
  const { byId } = useSubjects();
  const actions = useTaskActions();
  const ref = useRef<SwipeableMethods>(null);
  const subject = task.subject_id ? byId.get(task.subject_id) : undefined;
  const today = useToday();
  const done = task.status === "completed";
  const overdue = !done && task.due_date !== null && task.due_date < today;
  const level = displayPriority(task, today);

  const body = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${task.title}. ${dueLabel(task, locale, tz, t)}`}
      accessibilityActions={[
        { name: "complete", label: t("tasks.actions.markComplete") },
        { name: "postpone", label: t("mobile.tasks.postpone") },
      ]}
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === "complete") actions.complete(task);
        if (e.nativeEvent.actionName === "postpone") actions.postpone(task);
      }}
      onPress={() => router.push({ pathname: "/tasks/[id]", params: { id: task.id } })}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        paddingVertical: compact ? 10 : 12,
        paddingHorizontal: 12,
        backgroundColor: pressed ? colors.hover : colors.card,
        borderRadius: radii.lg,
      })}
    >
      <Checkbox
        checked={done}
        color={subject ? subjectVariant(subject.color, scheme, subject.name).solid : undefined}
        accessibilityLabel={t(done ? "common.a11y.markIncomplete" : "common.a11y.markComplete", { title: task.title })}
        onChange={(next) => (next ? actions.complete(task) : actions.uncomplete(task))}
      />
      <View style={{ flex: 1, gap: 3 }}>
        <Text variant="bodyStrong" numberOfLines={2} style={done ? { textDecorationLine: "line-through", opacity: 0.55 } : undefined}>
          {task.title}
        </Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          {subject ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
              <SubjectDot color={subjectVariant(subject.color, scheme, subject.name).solid} size={8} />
              <Text variant="caption" tone="muted" numberOfLines={1}>
                {subject.short_name ?? subject.name}
              </Text>
            </View>
          ) : null}
          <Text variant="caption" tone={overdue ? "danger" : "muted"} tabular>
            {overdue ? t("tasks.statuses.overdue") : dueLabel(task, locale, tz, t)}
          </Text>
          {task._conflict ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
              <TriangleExclamationPoint size={12} color={colors.warning} />
              <Text variant="caption" tone="warning">{t("sync.conflict")}</Text>
            </View>
          ) : task._pending ? (
            <CloudOff size={12} color={colors.textSubtle} accessibilityLabel={t("mobile.tasks.notSynced")} />
          ) : null}
        </View>
      </View>
      {level ? <PriorityBadge level={level} compact /> : null}
    </Pressable>
  );

  if (!swipeable || done) return body;

  return (
    <ReanimatedSwipeable
      ref={ref}
      friction={1.6}
      leftThreshold={64}
      rightThreshold={64}
      overshootFriction={8}
      onSwipeableOpen={(direction) => {
        ref.current?.close();
        if (direction === SwipeDirection.RIGHT) actions.complete(task);
        else actions.postpone(task);
      }}
      renderLeftActions={() => (
        <Pressable
          accessibilityElementsHidden
          onPress={() => actions.complete(task)}
          style={{ width: 96, borderRadius: radii.lg, marginRight: 8, backgroundColor: colors.successSoft, alignItems: "center", justifyContent: "center", gap: 4 }}
        >
          <Check size={20} color={colors.successText} />
          <Text variant="caption" style={{ color: colors.successText }}>{t("common.actions.done")}</Text>
        </Pressable>
      )}
      renderRightActions={() => (
        <Pressable
          accessibilityElementsHidden
          onPress={() => actions.postpone(task)}
          style={{ width: 96, borderRadius: radii.lg, marginLeft: 8, backgroundColor: colors.warningSoft, alignItems: "center", justifyContent: "center", gap: 4 }}
        >
          <CalendarClock size={20} color={colors.warningText} />
          <Text variant="caption" style={{ color: colors.warningText }}>{t("common.time.tomorrow")}</Text>
        </Pressable>
      )}
    >
      {body}
    </ReanimatedSwipeable>
  );
}
