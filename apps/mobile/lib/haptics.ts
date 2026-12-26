/** Thin, fail-safe haptics helper (no-ops on web / unsupported devices). */
import * as Haptics from "expo-haptics";
import { Platform } from "react-native";

import { ignoreFailure } from "./ignoreFailure";

const enabled = Platform.OS === "ios" || Platform.OS === "android";

function safe(p: Promise<void>) {
  void ignoreFailure(p, "haptics unsupported on this device");
}

export const haptics = {
  /** Light tap for buttons, toggles, tab changes. */
  tap: () => enabled && safe(Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)),
  /** Selection change (segmented controls, pickers). */
  select: () => enabled && safe(Haptics.selectionAsync()),
  /** Heavier press for primary actions (quick add, start focus). */
  press: () => enabled && safe(Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)),
  success: () => enabled && safe(Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)),
  warning: () => enabled && safe(Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)),
  error: () => enabled && safe(Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)),
};
