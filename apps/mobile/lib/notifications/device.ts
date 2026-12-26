/**
 * expo-notifications integration: permission flow, categories with actions, push token
 * registration (`POST /api/v1/devices`, falling back to the `register_device_token` RPC), local
 * scheduling and the response handler (complete / snooze / open deep link).
 */
import { registerDeviceToken } from "@syllo/database";
import Constants from "expo-constants";
import * as Device from "expo-device";
import { router } from "expo-router";
import * as Notifications from "expo-notifications";
import { AndroidImportance } from "expo-notifications";
import { Platform } from "react-native";

import { api, isApiError } from "../api";
import { safeAppPath } from "../deepLinks";
import { ignoreFailure } from "../ignoreFailure";
import { deviceTimeZone } from "../time";
import { getSupabase } from "../supabase";
import type { LocalScheduleRequest } from "./plan";

export type PermissionState = "granted" | "denied" | "undetermined" | "unavailable";

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
});

export async function getPermission(): Promise<PermissionState> {
  if (Platform.OS === "web") return "unavailable";
  const p = await Notifications.getPermissionsAsync();
  if (p.granted) return "granted";
  return p.canAskAgain ? "undetermined" : "denied";
}

export async function requestPermission(): Promise<PermissionState> {
  if (Platform.OS === "web") return "unavailable";
  const p = await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowBadge: true, allowSound: true } });
  return p.granted ? "granted" : p.canAskAgain ? "undetermined" : "denied";
}

export async function setupNotificationCategories(labels: { complete: string; snooze: string; start: string }): Promise<void> {
  if (Platform.OS === "web") return;
  await Notifications.setNotificationCategoryAsync("task", [
    { identifier: "complete", buttonTitle: labels.complete, options: { opensAppToForeground: false } },
    { identifier: "snooze", buttonTitle: labels.snooze, options: { opensAppToForeground: false } },
  ]);
  await Notifications.setNotificationCategoryAsync("session", [
    { identifier: "start", buttonTitle: labels.start, options: { opensAppToForeground: true } },
    { identifier: "snooze", buttonTitle: labels.snooze, options: { opensAppToForeground: false } },
  ]);
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync("reminders", { name: "Reminders", importance: AndroidImportance.HIGH });
    await Notifications.setNotificationChannelAsync("focus", { name: "Focus", importance: AndroidImportance.LOW });
  }
}

export type PushRegistration =
  | { status: "registered"; via: "api" | "database"; token: string }
  | { status: "requires_configuration"; reason: string }
  | { status: "unavailable"; reason: string }
  | { status: "denied" };

/** Registers this device for push. Never pretends: returns why it could not. */
export async function registerForPush(locale: "lv" | "en"): Promise<PushRegistration> {
  if (Platform.OS === "web" || !Device.isDevice) return { status: "unavailable", reason: "simulator" };
  if ((await getPermission()) !== "granted") return { status: "denied" };
  const projectId = (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId;
  if (!projectId) return { status: "requires_configuration", reason: "EAS_PROJECT_ID" };
  const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
  const platform = Platform.OS === "ios" ? "ios" : "android";
  try {
    await api.post("/devices", { token, platform, locale, timezone: deviceTimeZone() });
    return { status: "registered", via: "api", token };
  } catch (e) {
    if (isApiError(e) && (e.code === "unauthorized" || e.code === "validation_failed")) throw e;
    // API not deployed / unreachable → register directly through the RLS-protected RPC.
    const db = getSupabase();
    if (!db) return { status: "requires_configuration", reason: "EXPO_PUBLIC_SUPABASE_URL" };
    await registerDeviceToken(db, { token, platform, locale, appVersion: Constants.expoConfig?.version });
    return { status: "registered", via: "database", token };
  }
}

export async function scheduledSyllo(): Promise<{ identifier: string; fireAt: string | null; category: string | null }[]> {
  if (Platform.OS === "web") return [];
  const all = await Notifications.getAllScheduledNotificationsAsync();
  return all.map((n) => {
    const trig = n.trigger as { type?: string; value?: number; date?: number } | null;
    const fire = trig && "value" in trig && typeof trig.value === "number" ? new Date(trig.value).toISOString() : trig?.date ? new Date(trig.date).toISOString() : null;
    return { identifier: n.identifier, fireAt: fire, category: (n.content.data?.category as string | undefined) ?? null };
  });
}

export async function scheduleLocal(req: { identifier: string; title: string; body: string; fireAt: Date; data: Record<string, string>; categoryIdentifier?: string; channelId?: string }) {
  if (Platform.OS === "web") return;
  await Notifications.scheduleNotificationAsync({
    identifier: req.identifier,
    content: { title: req.title, body: req.body, data: req.data, categoryIdentifier: req.categoryIdentifier },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: req.fireAt, channelId: req.channelId ?? "reminders" },
  });
}

export async function applyLocalPlan(
  plan: { schedule: LocalScheduleRequest[]; cancel: string[] },
  render: (m: { key: string; params?: Record<string, string | number> }) => string,
) {
  for (const id of plan.cancel) await ignoreFailure(Notifications.cancelScheduledNotificationAsync(id), "cancel a local reminder that may already have fired");
  for (const s of plan.schedule) {
    await ignoreFailure(
      scheduleLocal({
        identifier: s.identifier,
        title: render(s.title),
        body: render(s.body),
        fireAt: s.fireAt,
        data: s.data,
        categoryIdentifier: s.categoryIdentifier,
      }),
      "schedule one local reminder without blocking the rest",
    );
  }
}

export function cancelLocal(identifier: string) {
  if (Platform.OS === "web") return Promise.resolve();
  return ignoreFailure(Notifications.cancelScheduledNotificationAsync(identifier), "cancel a local reminder that may already have fired");
}

export interface ResponseHandlers {
  completeTask: (taskId: string) => Promise<void>;
  snooze: (content: Notifications.NotificationContent, minutes: number) => Promise<void>;
}

/** Listens for notification taps / action buttons. Returns an unsubscribe function. */
export function listenForResponses(h: ResponseHandlers): () => void {
  if (Platform.OS === "web") return () => {};
  const sub = Notifications.addNotificationResponseReceivedListener((r) => {
    const data = (r.notification.request.content.data ?? {}) as Record<string, string>;
    const action = r.actionIdentifier;
    if (action === "complete" && data.taskId) void h.completeTask(data.taskId);
    else if (action === "snooze") void h.snooze(r.notification.request.content, 15);
    // Never open arbitrary URLs from a payload: sanitise to an in-app path first.
    else if (data.url) router.push(safeAppPath(data.url) as never);
  });
  return () => sub.remove();
}
