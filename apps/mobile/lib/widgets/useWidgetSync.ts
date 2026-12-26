/**
 * Keeps widgets fresh: rebuilds the snapshot when today's model changes (debounced) and when
 * the app goes to the background / comes back, and reconciles tasks ticked off on an
 * interactive widget (`completedIds`) into real completions. Widgets refresh when the app
 * publishes or when the OS reloads their timeline — never in real time.
 */
import { forecastWorkload } from "@syllo/planning-engine";
import { useEffect, useMemo, useRef } from "react";
import { AppState, Platform } from "react-native";

import { dueLabel } from "@/components/tasks/TaskCard";
import { publishWidgetSnapshot, registerWidgetTarget, type WidgetLabels, type WidgetSnapshot } from "../../modules/syllo-widgets";
import { widgetTargets } from "../../widgets/registry";
import { useAvailability, usePreferences, useSubjects, useSubtasks, useTasks, useTimeZone } from "../data/hooks";
import { setTaskCompleted } from "../data/mutations";
import { env } from "../env";
import { useBilling } from "../billing/BillingProvider";
import { widgetsAllowed } from "../billing/plans";
import { useFocusTimer } from "../focus";
import { useI18n } from "../i18n";
import { useSyncEngine } from "../offline/OfflineProvider";
import { itemsToEngineEvents, preferencesToEngine, taskToEngine } from "../planning/mappers";
import { useTodayModel } from "../planning/useTodayData";
import { buildWidgetSnapshot } from "./buildSnapshot";

let registered = false;

export function useWidgetSync() {
  const { t, tm, locale, intlLocale } = useI18n();
  const tz = useTimeZone();
  const engine = useSyncEngine();
  const { model, items } = useTodayModel();
  const tasksQ = useTasks();
  const subtasks = useSubtasks();
  const subjects = useSubjects();
  const prefs = usePreferences();
  const availability = useAvailability();
  const focus = useFocusTimer();
  const billing = useBilling();
  const targets = useMemo(() => (env.widgetsEnabled && Platform.OS !== "web" ? widgetTargets() : {}), []);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (registered) return;
    registered = true;
    for (const [name, target] of Object.entries(targets)) registerWidgetTarget(name, target);
  }, [targets]);

  const labels: WidgetLabels = useMemo(
    () => ({
      today: t("common.time.today"),
      nextLesson: t("dashboard.nextLesson.title"),
      deadlines: t("widgets.upcomingTests.name"),
      progress: t("mobile.widgets.progress"),
      recommendation: t("dashboard.recommendation.title"),
      workload: t("planning.workload.title"),
      focus: t("focus.title"),
      noLessons: t("widgets.noLessons"),
      nothingDue: t("widgets.nothingDue"),
      allDone: t("dashboard.completion.title"),
      signIn: t("widgets.placeholder"),
      hidden: t("widgets.hidden"),
      startFocus: t("focus.start"),
      updated: t("mobile.widgets.updated"),
      tasksLeft: t("mobile.widgets.tasksLeft"),
      room: t("calendar.fields.room"),
      proOnly: t("mobile.billing.widgetProOnly"),
      premium: t("subscription.plans.pro.name"),
      nextTest: t("mobile.widgets.nextTest"),
    }),
    [t],
  );

  const snapshot = useMemo<WidgetSnapshot | null>(() => {
    if (!model) return null;
    const workload = forecastWorkload({
      now: new Date(),
      tasks: tasksQ.tasks.map((x) => taskToEngine(x, subtasks.byTask.get(x.id) ?? [])),
      events: itemsToEngineEvents(items),
      sessions: [],
      preferences: preferencesToEngine(prefs.data, availability.data ?? [], tz),
      days: 7,
    }).days;
    return buildWidgetSnapshot({
      now: new Date(),
      locale,
      model,
      subjects: subjects.byId,
      tasks: tasksQ.tasks,
      workload,
      hideSensitive: prefs.data?.hide_sensitive_widgets ?? false,
      isPro: widgetsAllowed(billing.status),
      focus: { state: focus.state, view: focus.view, taskTitle: focus.state.taskId ? tasksQ.byId.get(focus.state.taskId)?.title ?? null : null },
      labels,
      render: (m) => tm(m, (kind, id) => (kind === "task" ? tasksQ.byId.get(id)?.title : kind === "subject" ? subjects.byId.get(id)?.name : null)),
      dueLabel: (task) => dueLabel(task, locale, tz, t),
      weekdayLabel: (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString(intlLocale, { weekday: "narrow", timeZone: "UTC" }),
    });
    // focus.view changes every second while running; publish on phase/status changes only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model, items, tasksQ.tasks, subtasks.byTask, subjects.byId, prefs.data, availability.data, tz, locale, labels, focus.state.status, focus.state.segment?.kind, focus.view.endsAt, billing.status?.plan, billing.status?.widgets]);

  const publish = useRef<() => void>(() => undefined);
  useEffect(() => {
    publish.current = () => {
      if (!snapshot || Object.keys(targets).length === 0) return;
      void publishWidgetSnapshot(snapshot, { appGroup: env.appGroup, hiddenTaskLabel: labels.hidden });
    };
  }, [snapshot, targets, labels.hidden]);

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => publish.current(), 1500);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [snapshot]);

  // Reconcile widget ticks on foreground, publish when leaving the app.
  useEffect(() => {
    const reconcile = async () => {
      if (!engine) return;
      const ids = new Set<string>();
      for (const target of Object.values(targets) as { getTimeline?: () => Promise<{ props: unknown }[]> }[]) {
        const timeline = await target.getTimeline?.().catch(() => []);
        const last = timeline?.at(-1)?.props as { snapshot?: WidgetSnapshot } | undefined;
        for (const id of last?.snapshot?.completedIds ?? []) ids.add(id);
      }
      for (const id of ids) {
        const task = tasksQ.byId.get(id);
        if (task && task.status !== "completed") await setTaskCompleted(engine, task, true);
      }
    };
    void reconcile();
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "background") publish.current();
      if (s === "active") void reconcile();
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, targets]);
}
