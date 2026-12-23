/**
 * Focus mode on the timestamp-based timer core (focus / pomodoro / stopwatch): current task,
 * its subtasks, notes, phase-end local notification, iOS Live Activity / Android ongoing
 * notification, keep-awake, and an end-of-session questionnaire that writes
 * `study_sessions.actual_minutes` and `tasks.actual_minutes` (offline-capable).
 */
import { formatDuration } from "@syllo/i18n";
import { useKeepAwake } from "expo-keep-awake";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { Pause, Play, SkipForward, Square } from "lucide-react-native";
import { useEffect, useMemo, useRef, useState } from "react";
import { TextInput, View } from "react-native";

import { ChipRow } from "@/components/common/Chips";
import { Screen } from "@/components/layout/Screen";
import { Button, Card, Checkbox, IconButton, ProgressRing, SegmentedControl, Sheet, Text, useToast, type SheetRef } from "@/components/ui";
import { useSessions, useSubtasks, useTasks, useToday } from "@/lib/data/hooks";
import { logFocusSession, toggleSubtask } from "@/lib/data/mutations";
import { DEFAULT_POMODORO, DEFAULT_STOPWATCH_MAX_MS, totalFocusMs, useFocusTimer, type TimerConfig } from "@/lib/focus";
import { hideFocusSurfaces, showFocusSurfaces } from "@/lib/focus/liveActivity";
import { haptics } from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { cancelLocal, getPermission, scheduleLocal } from "@/lib/notifications/device";
import { useSyncEngine } from "@/lib/offline/OfflineProvider";
import { useTheme } from "@/lib/theme/ThemeProvider";
import { radii, typeScale } from "@/theme/tokens";

type Mode = "focus" | "pomodoro" | "stopwatch";
const PHASE_NOTIFICATION = "syllo-focus-phase-end";

function KeepAwake() {
  useKeepAwake("syllo-focus");
  return null;
}

function clock(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export default function Focus() {
  const params = useLocalSearchParams<{ taskId?: string; sessionId?: string }>();
  const { t, locale } = useI18n();
  const { colors } = useTheme();
  const toast = useToast();
  const engine = useSyncEngine();
  const today = useToday();
  const timer = useFocusTimer();
  const tasksQ = useTasks();
  const subtasksQ = useSubtasks();
  const sessionsQ = useSessions(today, 1);
  const endSheet = useRef<SheetRef>(null);
  const [mode, setMode] = useState<Mode>("pomodoro");
  const [minutes, setMinutes] = useState(25);
  const [taskId, setTaskId] = useState<string | null>(params.taskId ?? null);
  const [notes, setNotes] = useState("");
  const [finishedTask, setFinishedTask] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  const s = timer.state;
  const v = timer.view;
  const activeTaskId = s.taskId ?? taskId;
  const task = activeTaskId ? tasksQ.byId.get(activeTaskId) : undefined;
  const subtasks = (activeTaskId ? subtasksQ.byTask.get(activeTaskId) : undefined) ?? [];
  const session = useMemo(
    () => sessionsQ.sessions.find((x) => x.id === (s.sessionId ?? params.sessionId)) ?? sessionsQ.sessions.find((x) => x.task_id === activeTaskId && x.status === "planned") ?? null,
    [sessionsQ.sessions, s.sessionId, params.sessionId, activeTaskId],
  );
  const activeTasks = tasksQ.tasks.filter((x) => x.status === "todo" || x.status === "in_progress");
  const running = s.status === "running" || s.status === "break";
  const live = running || s.status === "paused";
  const phaseLabel = v.segmentKind === "short_break" || v.segmentKind === "long_break" ? t("focus.break") : t("focus.title");

  // Phase-end notification + Live Activity / ongoing notification follow the timer state.
  useEffect(() => {
    if (!timer.ready) return;
    void cancelLocal(PHASE_NOTIFICATION);
    if (live) {
      void showFocusSurfaces({ title: task?.title ?? t("focus.title"), phaseLabel, pausedLabel: t("focus.pause"), view: v, startedAt: s.startedAt ?? Date.now(), accent: colors.primary });
      if (v.endsAt && running) {
        void getPermission().then((p) => {
          if (p !== "granted") return;
          void scheduleLocal({
            identifier: PHASE_NOTIFICATION,
            title: v.segmentKind === "focus" ? t("focus.completed") : t("mobile.focus.breakOver"),
            body: task?.title ?? "",
            fireAt: new Date(v.endsAt!),
            data: { url: "syllo://focus", category: "focus" },
            channelId: "focus",
          });
        });
      }
    } else {
      void hideFocusSurfaces();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timer.ready, s.status, v.segmentKind, v.endsAt, task?.title]);

  // Session finished on its own (or replayed after background) → questionnaire.
  const prevStatus = useRef(s.status);
  useEffect(() => {
    if (prevStatus.current !== "finished" && s.status === "finished") {
      haptics.success();
      endSheet.current?.present();
    }
    prevStatus.current = s.status;
  }, [s.status]);

  const start = () => {
    const config: TimerConfig =
      mode === "focus"
        ? { mode: "focus", durationMs: minutes * 60_000 }
        : mode === "pomodoro"
          ? { mode: "pomodoro", ...DEFAULT_POMODORO, focusMs: minutes * 60_000 }
          : { mode: "stopwatch", maxMs: DEFAULT_STOPWATCH_MAX_MS };
    haptics.press();
    timer.start(config, { taskId, sessionId: session?.id ?? null });
  };

  const save = async () => {
    if (!engine) return;
    setSaving(true);
    try {
      const focusMs = totalFocusMs(s, Date.now());
      const startedAt = new Date(s.startedAt ?? Date.now() - focusMs);
      await logFocusSession(engine, {
        taskId: s.taskId,
        task: task ?? null,
        session,
        startedAt,
        endedAt: new Date(s.finishedAt ?? Date.now()),
        focusMinutes: focusMs / 60_000,
        plannedMinutes: session?.planned_minutes ?? minutes,
        notes: notes.trim() || null,
        completedTask: finishedTask,
        progressDelta: progress,
      });
      toast.show({ message: t("focus.completedSummary", { duration: formatDuration(Math.max(1, Math.round(focusMs / 60_000)), locale), title: task?.title ?? t("focus.title") }), tone: "success" });
      endSheet.current?.dismiss();
      timer.reset();
      await hideFocusSurfaces();
      router.back();
    } finally {
      setSaving(false);
    }
  };

  const focusedMinutes = Math.round(totalFocusMs(s, Date.now()) / 60_000);

  return (
    <Screen edgeTop={false}>
      <Stack.Screen options={{ title: t("focus.title") }} />
      {running ? <KeepAwake /> : null}

      {s.status === "idle" ? (
        <>
          <SegmentedControl<Mode>
            value={mode}
            onChange={setMode}
            options={[
              { value: "pomodoro", label: t("mobile.focus.pomodoro") },
              { value: "focus", label: t("mobile.focus.timer") },
              { value: "stopwatch", label: t("mobile.focus.stopwatch") },
            ]}
          />
          {mode !== "stopwatch" ? (
            <View style={{ gap: 8 }}>
              <Text variant="footnote" tone="muted">{t("focus.sessionLength")}</Text>
              <ChipRow value={minutes} onChange={setMinutes} options={[15, 20, 25, 30, 45, 50, 60, 90].map((m) => ({ value: m, label: t("common.duration.minutesShort", { minutes: m }) }))} />
            </View>
          ) : null}
          <View style={{ gap: 8 }}>
            <Text variant="footnote" tone="muted">{t("focus.chooseTask")}</Text>
            <ChipRow value={taskId} onChange={setTaskId} options={[{ value: null, label: t("common.states.none") }, ...activeTasks.slice(0, 30).map((x) => ({ value: x.id, label: x.title.slice(0, 40) }))]} />
          </View>
          <Button title={t("focus.start")} icon={Play} onPress={start} fullWidth haptic="press" />
          <Text variant="caption" tone="subtle" align="center">{t("focus.doNotDisturb")}</Text>
        </>
      ) : (
        <View style={{ alignItems: "center", gap: 18, paddingTop: 12 }}>
          <Text variant="overline" tone={v.segmentKind === "focus" ? "primary" : "success"}>
            {phaseLabel}{s.config?.mode === "pomodoro" ? ` · ${v.cycle}/${s.config.cycles ?? "∞"}` : ""}
          </Text>
          <ProgressRing progress={v.progress} size={240} strokeWidth={14} color={v.segmentKind === "focus" ? colors.primary : colors.success} accessibilityLabel={t("focus.remaining", { time: clock(v.remainingMs ?? v.elapsedMs) })}>
            <Text variant="display" tabular accessibilityLiveRegion="none">{clock(v.remainingMs ?? v.elapsedMs)}</Text>
            <Text variant="footnote" tone="muted">{s.status === "paused" ? t("focus.pause") : s.status === "finished" ? t("focus.completed") : ""}</Text>
          </ProgressRing>
          <View style={{ flexDirection: "row", gap: 18, alignItems: "center" }}>
            {s.status !== "finished" ? (
              <>
                <IconButton icon={Square} variant="filled" size={52} accessibilityLabel={t("focus.stop")} onPress={() => timer.stop()} />
                <IconButton icon={running ? Pause : Play} variant="primary" size={72} accessibilityLabel={running ? t("focus.pause") : t("focus.resume")} onPress={() => (running ? timer.pause() : timer.resume())} />
                <IconButton icon={SkipForward} variant="filled" size={52} accessibilityLabel={v.segmentKind === "focus" ? t("mobile.focus.skipPhase") : t("focus.skipBreak")} onPress={() => timer.skip()} />
              </>
            ) : (
              <Button title={t("focus.logTime")} onPress={() => endSheet.current?.present()} />
            )}
          </View>
          <Text variant="footnote" tone="muted" tabular>{t("mobile.focus.focusedSoFar", { duration: formatDuration(focusedMinutes, locale) })}</Text>
        </View>
      )}

      {task ? (
        <Card style={{ gap: 8 }}>
          <Text variant="overline" tone="muted">{t("focus.workingOn")}</Text>
          <Text variant="bodyStrong">{task.title}</Text>
          {subtasks.map((st) => (
            <Checkbox key={st.id} checked={st.is_completed} label={st.title} onChange={(c) => engine && void toggleSubtask(engine, st, c)} />
          ))}
        </Card>
      ) : null}

      {live ? (
        <TextInput
          value={notes}
          onChangeText={setNotes}
          multiline
          placeholder={t("mobile.focus.notesPlaceholder")}
          placeholderTextColor={colors.textSubtle}
          accessibilityLabel={t("mobile.focus.notes")}
          style={[typeScale.body, { minHeight: 80, color: colors.text, padding: 12, borderRadius: radii.md, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, textAlignVertical: "top" }]}
        />
      ) : null}

      <Sheet ref={endSheet} accessibilityLabel={t("focus.completed")}>
        <View style={{ gap: 14 }}>
          <Text variant="title3">{t("focus.completed")}</Text>
          <Text variant="body" tone="muted">{t("mobile.focus.focusedSoFar", { duration: formatDuration(Math.max(1, focusedMinutes), locale) })}</Text>
          {task ? (
            <>
              <Checkbox checked={finishedTask} onChange={setFinishedTask} label={t("mobile.focus.finishedTask")} />
              <Text variant="footnote" tone="muted">{t("mobile.focus.progressQuestion")}</Text>
              <ChipRow value={progress} onChange={setProgress} options={[{ value: null, label: t("common.actions.skip") }, ...[10, 25, 50, 75].map((p) => ({ value: p, label: `+${p}%` }))]} />
            </>
          ) : null}
          <Button title={t("common.actions.save")} loading={saving} onPress={() => void save()} fullWidth />
          <Button
            title={t("common.actions.discard")}
            variant="ghost"
            onPress={() => {
              endSheet.current?.dismiss();
              timer.reset();
              void hideFocusSurfaces();
            }}
          />
        </View>
      </Sheet>
    </Screen>
  );
}
