/**
 * Task detail: read-only original instructions, AI summary/steps, priority explanation,
 * subtasks (add / complete / delete), edit fields, start focus, AI actions, delete.
 */
import { computePriority } from "@syllo/planning-engine";
import { addDaysLocal, withContentKeys } from "@syllo/utils";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { CalendarClock, Play, Sparkles, Trash, X } from "lucide-react-native";
import { useMemo, useState } from "react";
import { Alert, TextInput, View } from "react-native";

import { ChipRow } from "@/components/common/Chips";
import { PriorityExplanation } from "@/components/home/HomeSections";
import { Screen } from "@/components/layout/Screen";
import { dueLabel } from "@/components/tasks/TaskCard";
import { Button, Card, Checkbox, EmptyState, IconButton, PriorityBadge, SubjectDot, Text, useToast } from "@/components/ui";
import { useSubjects, useSubtasks, useTasks, useTimeZone, useToday } from "@/lib/data/hooks";
import { createSubtask, deleteSubtask, deleteTask, toggleSubtask, updateTask } from "@/lib/data/mutations";
import { useI18n } from "@/lib/i18n";
import { useSyncEngine } from "@/lib/offline/OfflineProvider";
import { taskToEngine } from "@/lib/planning/mappers";
import { displayPriority } from "@/lib/tasks/displayPriority";
import { useTaskActions } from "@/lib/tasks/useTaskActions";
import { useTheme } from "@/lib/theme/ThemeProvider";
import { radii, subjectVariant, typeScale } from "@/theme/tokens";
import type { PriorityLevel } from "@syllo/types";

function jsonSteps(v: unknown): string[] {
  if (Array.isArray(v)) return v.map((s) => (typeof s === "string" ? s : typeof s === "object" && s && "title" in s ? String((s as { title: unknown }).title) : "")).filter(Boolean);
  return [];
}

export default function TaskDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, locale } = useI18n();
  const tz = useTimeZone();
  const today = useToday();
  const { colors, scheme } = useTheme();
  const engine = useSyncEngine();
  const toast = useToast();
  const actions = useTaskActions();
  const tasksQ = useTasks();
  const subtasksQ = useSubtasks();
  const subjects = useSubjects();
  const task = id ? tasksQ.byId.get(id) : undefined;
  const subtasks = useMemo(() => (id ? subtasksQ.byTask.get(id) : undefined) ?? [], [id, subtasksQ.byTask]);
  const [newStep, setNewStep] = useState("");
  const [editingTitle, setEditingTitle] = useState<string | null>(null);

  const priority = useMemo(
    () => (task ? computePriority(taskToEngine(task, subtasks), { now: new Date(), timezone: tz }) : null),
    [task, subtasks, tz],
  );

  if (!task) {
    return (
      <Screen edgeTop={false}>
        <Stack.Screen options={{ title: "" }} />
        <EmptyState icon={X} title={tasksQ.loading ? t("common.states.loading") : t("mobile.tasks.notFound")} />
      </Screen>
    );
  }

  const subject = task.subject_id ? subjects.byId.get(task.subject_id) : undefined;
  const v = subjectVariant(subject?.color, scheme, subject?.name ?? "");
  const done = task.status === "completed";
  const steps = jsonSteps(task.ai_suggested_steps);
  const patch = (p: Parameters<typeof updateTask>[2]) => engine && void updateTask(engine, task, p);

  return (
    <Screen edgeTop={false}>
      <Stack.Screen options={{ title: t(`tasks.types.${task.task_type}`) }} />
      <View style={{ gap: 8 }}>
        {subject ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <SubjectDot color={v.solid} />
            <Text variant="callout" style={{ color: v.text }}>{subject.name}</Text>
          </View>
        ) : null}
        {editingTitle !== null ? (
          <TextInput
            value={editingTitle}
            onChangeText={setEditingTitle}
            autoFocus
            onBlur={() => {
              if (editingTitle.trim() && editingTitle.trim() !== task.title) patch({ title: editingTitle.trim().slice(0, 300) });
              setEditingTitle(null);
            }}
            style={[typeScale.title2, { color: colors.text, borderBottomWidth: 1, borderColor: colors.primary }]}
            accessibilityLabel={t("mobile.quickAdd.titleLabel")}
          />
        ) : (
          <Text variant="title2" onPress={() => setEditingTitle(task.title)} accessibilityHint={t("common.actions.edit")}>
            {task.title}
          </Text>
        )}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <Text variant="footnote" tone="muted">{dueLabel(task, locale, tz, t)}</Text>
          {displayPriority(task, today, priority?.level) ? <PriorityBadge level={displayPriority(task, today, priority?.level)!} /> : null}
          {task._pending ? <Text variant="caption" tone="subtle">{t("mobile.tasks.notSynced")}</Text> : null}
        </View>
      </View>

      <View style={{ flexDirection: "row", gap: 8 }}>
        <Button
          title={done ? t("tasks.actions.markIncomplete") : t("tasks.actions.markComplete")}
          variant={done ? "secondary" : "primary"}
          style={{ flex: 1 }}
          onPress={() => (done ? actions.uncomplete(task) : actions.complete(task))}
        />
        {!done ? <Button title={t("tasks.actions.start")} icon={Play} variant="secondary" onPress={() => router.push({ pathname: "/focus", params: { taskId: task.id } })} /> : null}
      </View>

      {task.original_instructions ? (
        <Card style={{ gap: 6 }}>
          <Text variant="overline" tone="muted">{t("tasks.details.originalInstructions")}</Text>
          <Text variant="body" selectable>{task.original_instructions}</Text>
          <Text variant="caption" tone="subtle">{t("tasks.details.originalInstructionsNote")}</Text>
        </Card>
      ) : null}

      {task.ai_summary || steps.length ? (
        <Card style={{ gap: 6, backgroundColor: colors.aiSoft }}>
          {task.ai_summary ? (
            <>
              <Text variant="overline" style={{ color: colors.aiText }}>{t("tasks.details.aiSummary")}</Text>
              <Text variant="body">{task.ai_summary}</Text>
            </>
          ) : null}
          {steps.length ? (
            <>
              <Text variant="overline" style={{ color: colors.aiText }}>{t("tasks.details.aiSteps")}</Text>
              {withContentKeys(steps).map(({ key, item: s }, i) => <Text key={key} variant="body">{i + 1}. {s}</Text>)}
            </>
          ) : null}
        </Card>
      ) : null}

      <Card style={{ gap: 10 }}>
        <Text variant="h4">{t("tasks.details.subtaskProgress", { done: subtasks.filter((s) => s.is_completed).length, total: subtasks.length })}</Text>
        {subtasks.map((s) => (
          <View key={s.id} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Checkbox checked={s.is_completed} label={s.title} onChange={(c) => engine && void toggleSubtask(engine, s, c)} celebrate={false} />
            </View>
            <IconButton icon={X} size={32} accessibilityLabel={t("common.actions.remove")} onPress={() => engine && void deleteSubtask(engine, s)} />
          </View>
        ))}
        <TextInput
          value={newStep}
          onChangeText={setNewStep}
          placeholder={t("tasks.actions.addSubtask")}
          placeholderTextColor={colors.textSubtle}
          returnKeyType="done"
          onSubmitEditing={() => {
            if (!engine || !newStep.trim()) return;
            void createSubtask(engine, task.id, newStep.trim().slice(0, 300), subtasks.length);
            setNewStep("");
          }}
          style={[typeScale.body, { color: colors.text, paddingVertical: 10, paddingHorizontal: 12, borderRadius: radii.md, backgroundColor: colors.backgroundMuted }]}
          accessibilityLabel={t("tasks.actions.addSubtask")}
        />
      </Card>

      <Card style={{ gap: 10 }}>
        <Text variant="footnote" tone="muted">{t("tasks.actions.changeDueDate")}</Text>
        <ChipRow
          value={task.due_date}
          onChange={(d) => patch({ due_date: d })}
          options={[
            { value: today, label: t("common.time.today") },
            { value: addDaysLocal(today, 1), label: t("common.time.tomorrow") },
            { value: addDaysLocal(today, 7), label: t("common.time.nextWeek") },
            ...(task.due_date && ![today, addDaysLocal(today, 1), addDaysLocal(today, 7)].includes(task.due_date) ? [{ value: task.due_date, label: dueLabel(task, locale, tz, t) }] : []),
            { value: null, label: t("common.time.noDate") },
          ]}
        />
        <Text variant="footnote" tone="muted">{t("tasks.actions.setPriority")}</Text>
        <ChipRow<PriorityLevel | null>
          value={task.manual_priority}
          onChange={(p) => patch({ manual_priority: p })}
          options={[{ value: null, label: t("priority.automatic") }, ...(["critical", "high", "medium", "low"] as const).map((l) => ({ value: l, label: t(`priority.levels.${l}`) }))]}
        />
        <Text variant="footnote" tone="muted">{t("tasks.actions.estimateTime")}</Text>
        <ChipRow
          value={task.estimated_minutes}
          onChange={(m) => patch({ estimated_minutes: m })}
          options={[{ value: null, label: t("mobile.quickAdd.estimateAuto") }, ...[15, 30, 45, 60, 90, 120, 180].map((m) => ({ value: m, label: t("common.duration.minutesShort", { minutes: m }) }))]}
        />
      </Card>

      {priority && !done ? (
        <Card>
          <PriorityExplanation result={priority} />
        </Card>
      ) : null}

      <View style={{ gap: 8 }}>
        <Button
          title={t("tasks.actions.breakDown")}
          icon={Sparkles}
          variant="secondary"
          onPress={() => router.push({ pathname: "/assistant", params: { prompt: t("mobile.ai.breakDownPrompt", { title: task.title }) } })}
        />
        <Button
          title={t("tasks.actions.explain")}
          icon={Sparkles}
          variant="secondary"
          onPress={() => router.push({ pathname: "/assistant", params: { prompt: t("mobile.ai.explainPrompt", { title: task.title }) } })}
        />
        {!done ? <Button title={t("tasks.actions.reschedule")} icon={CalendarClock} variant="ghost" onPress={() => actions.postpone(task)} /> : null}
        <Button
          title={t("tasks.actions.delete")}
          icon={Trash}
          variant="ghost"
          onPress={() =>
            Alert.alert(t("tasks.actions.delete"), task.title, [
              { text: t("common.actions.cancel"), style: "cancel" },
              {
                text: t("common.actions.delete"),
                style: "destructive",
                onPress: () => {
                  if (!engine) return;
                  void deleteTask(engine, task).then(() => {
                    toast.show({ message: t("common.states.deleted") });
                    router.back();
                  });
                },
              },
            ])
          }
        />
      </View>
    </Screen>
  );
}
