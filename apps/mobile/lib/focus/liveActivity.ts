/**
 * Focus Live Activity (iOS) + ongoing notification (Android), both best-effort and honest:
 * they only run in builds that include the widget extension (`SYLLO_WIDGETS=1`) / have
 * notification permission. Nothing is faked when unavailable.
 */
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";

import { env } from "../env";
import { ignoreFailure } from "../ignoreFailure";
import type { TimerView } from "./timer";

type Activity = { update: (p: object) => Promise<void>; end: (policy?: "default" | "immediate") => Promise<void> };
let current: Activity | null = null;
const ONGOING_ID = "syllo-focus-ongoing";

function factory(): { start: (p: object, url?: string) => Activity } | null {
  if (Platform.OS !== "ios" || !env.widgetsEnabled) return null;
  try {
    // Lazily required so builds without the widget extension never touch the native module.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return (require("../../widgets/ios/FocusActivity") as { focusActivity: { start: (p: object, url?: string) => Activity } }).focusActivity;
  } catch {
    return null;
  }
}

export interface FocusSurfaceInput {
  title: string;
  phaseLabel: string;
  pausedLabel: string;
  view: TimerView;
  startedAt: number;
  accent: string;
}

export async function showFocusSurfaces(input: FocusSurfaceInput): Promise<void> {
  const props = {
    title: input.title,
    phaseLabel: input.phaseLabel,
    endsAt: input.view.endsAt,
    startedAt: input.startedAt,
    paused: input.view.status === "paused",
    pausedLabel: input.pausedLabel,
    accent: input.accent,
  };
  if (Platform.OS === "ios") {
    const f = factory();
    if (!f) return;
    try {
      if (current) await current.update(props);
      else current = f.start(props, "werloo://focus");
    } catch {
      current = null;
    }
    return;
  }
  if (Platform.OS === "android") {
    const perm = await Notifications.getPermissionsAsync();
    if (!perm.granted) return;
    await ignoreFailure(
      Notifications.scheduleNotificationAsync({
        identifier: ONGOING_ID,
        content: {
          title: `${input.phaseLabel} · ${input.title}`,
          body: input.view.status === "paused" ? input.pausedLabel : "",
          sticky: true,
          autoDismiss: false,
          data: { url: "werloo://focus" },
        },
        trigger: { channelId: "focus" } as Notifications.NotificationTriggerInput,
      }),
      "show the ongoing focus notification; the in-app timer keeps running",
    );
  }
}

export async function hideFocusSurfaces(): Promise<void> {
  if (current) {
    await ignoreFailure(current.end("immediate"), "end the focus Live Activity");
    current = null;
  }
  if (Platform.OS === "android") await ignoreFailure(Notifications.dismissNotificationAsync(ONGOING_ID), "dismiss the ongoing focus notification");
}
