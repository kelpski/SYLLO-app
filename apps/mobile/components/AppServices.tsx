/**
 * Background services for the signed-in app: notification categories / actions / push
 * registration, local reminders planned on-device when push isn't available or the device is
 * offline, widget snapshots, the share sheet → Smart Import, server priority recalculation
 * after reconnect, and preference sync (theme, reduced motion).
 */
import NetInfo from "@react-native-community/netinfo";
import { useShareIntent } from "expo-share-intent";
import { router } from "expo-router";
import { useEffect, useRef } from "react";
import { AppState } from "react-native";

import { useNotificationPrefs, usePreferences, useSessions, useSubjects, useTasks, useTimeZone, useToday } from "@/lib/data/hooks";
import { setTaskCompleted } from "@/lib/data/mutations";
import { env } from "@/lib/env";
import { useI18n } from "@/lib/i18n";
import { applyLocalPlan, getPermission, listenForResponses, registerForPush, scheduleLocal, scheduledSyllo, setupNotificationCategories, cancelLocal, type PushRegistration } from "@/lib/notifications/device";
import { LOCAL_CATEGORIES, planLocalNotifications, preferencesForPlanner } from "@/lib/notifications/plan";
import { useSyncEngine, useSyncStatus } from "@/lib/offline/OfflineProvider";
import { recalcDelayMs, recalculate } from "@/lib/planning/api";
import { ignoreFailure } from "@/lib/ignoreFailure";
import { useCalendarItems } from "@/lib/planning/useTodayData";
import { useTheme } from "@/lib/theme/ThemeProvider";
import { useWidgetSync } from "@/lib/widgets/useWidgetSync";

export function AppServices() {
  const { t, tm, locale } = useI18n();
  const tz = useTimeZone();
  const today = useToday();
  const engine = useSyncEngine();
  const sync = useSyncStatus();
  const tasks = useTasks();
  const subjects = useSubjects();
  const sessions = useSessions(today, 3);
  const cal = useCalendarItems(today, 3);
  const prefs = usePreferences();
  const notifPrefs = useNotificationPrefs();
  const { setPreference, preference, setAppReducedMotion } = useTheme();
  const push = useRef<PushRegistration | null>(null);
  const tasksRef = useRef(tasks.byId);
  useEffect(() => {
    tasksRef.current = tasks.byId;
  }, [tasks.byId]);

  useWidgetSync();

  // Notification categories, actions and push registration.
  useEffect(() => {
    void setupNotificationCategories({ complete: t("notifications.actions.markDone"), snooze: t("notifications.actions.snooze"), start: t("notifications.actions.start") });
    void getPermission().then(async (p) => {
      if (p === "granted") push.current = (await ignoreFailure(registerForPush(locale), "register for push; retried on next launch")) ?? null;
    });
    return listenForResponses({
      completeTask: async (taskId) => {
        const task = tasksRef.current.get(taskId);
        if (engine && task) await setTaskCompleted(engine, task, true);
      },
      snooze: async (content, minutes) => {
        await scheduleLocal({
          identifier: `snooze:${Date.now()}`,
          title: content.title ?? "Werloo",
          body: content.body ?? "",
          fireAt: new Date(Date.now() + minutes * 60_000),
          data: (content.data ?? {}) as Record<string, string>,
          categoryIdentifier: content.categoryIdentifier ?? undefined,
        });
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, locale]);

  // On-device reminders when push can't deliver them (not registered, or offline).
  useEffect(() => {
    const h = setTimeout(() => {
      void (async () => {
        if ((await getPermission()) !== "granted" || !tasks.data) return;
        const local = push.current?.status !== "registered" || !sync.online;
        const existing = await scheduledSyllo();
        if (!local) {
          for (const e of existing) if (e.category && (LOCAL_CATEGORIES as readonly string[]).includes(e.category)) await cancelLocal(e.identifier);
          return;
        }
        const plan = planLocalNotifications({
          now: new Date(),
          timeZone: tz,
          locale,
          preferences: preferencesForPlanner(prefs.data, notifPrefs.data ?? []),
          tasks: tasks.tasks,
          sessions: sessions.sessions,
          lessons: cal.items,
          subjects: subjects.byId,
          existing,
        });
        await applyLocalPlan(plan, (m) => tm(m));
      })();
    }, 2000);
    return () => clearTimeout(h);
  }, [tasks.data, tasks.tasks, sessions.sessions, cal.items, prefs.data, notifPrefs.data, sync.online, tz, locale, subjects.byId, tm]);

  // Stored priorities: recalculate on reconnect, on foreground and again at the server's
  // `nextChangeAt` (when a level changes just because time passes). Local ones are always live.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const run = () => {
      void recalculate()
        .then((r) => {
          if (timer) clearTimeout(timer);
          const delay = recalcDelayMs(r.nextChangeAt);
          timer = delay == null ? null : setTimeout(run, delay);
        })
        // Offline or not configured: priorities are still derived locally, and the next run retries.
        .catch(() => undefined);
    };
    run();
    let wasOnline = true;
    const offNet = NetInfo.addEventListener((s) => {
      const online = s.isConnected !== false && s.isInternetReachable !== false;
      if (online && !wasOnline) run();
      wasOnline = online;
    });
    const app = AppState.addEventListener("change", (s) => {
      if (s === "active") run();
    });
    return () => {
      offNet();
      app.remove();
      if (timer) clearTimeout(timer);
    };
  }, []);

  // Theme / reduced motion follow user_preferences (set on any device).
  const appliedPrefs = useRef(false);
  useEffect(() => {
    if (!prefs.data || prefs.fromCache) return;
    setAppReducedMotion(prefs.data.reduced_motion);
    if (!appliedPrefs.current && prefs.data.theme !== preference) setPreference(prefs.data.theme);
    appliedPrefs.current = true;
  }, [prefs.data, prefs.fromCache, preference, setPreference, setAppReducedMotion]);

  // Share sheet → Smart Import.
  const share = useShareIntent({ disabled: !env.shareIntentEnabled, resetOnBackground: true });
  useEffect(() => {
    if (!share.hasShareIntent) return;
    const s = share.shareIntent;
    const file = s.files?.[0];
    if (file) router.push({ pathname: "/import", params: { fileUri: file.path, fileName: file.fileName, mimeType: file.mimeType } });
    else if (s.text || s.webUrl) router.push({ pathname: "/import", params: { text: s.text ?? s.webUrl ?? "" } });
    share.resetShareIntent();
  }, [share.hasShareIntent, share.shareIntent, share]);

  return null;
}
