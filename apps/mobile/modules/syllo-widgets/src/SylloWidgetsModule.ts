import { requireOptionalNativeModule } from "expo";

/**
 * Native half (Expo Modules API):
 *  - iOS: writes the snapshot JSON to `UserDefaults(suiteName: <App Group>)` and calls
 *    `WidgetCenter.shared.reloadAllTimelines()`.
 *  - Android: writes to `SharedPreferences("syllo_widgets")` (widgets run in the app process).
 *
 * The raw JSON channel is for native code that runs without JS — App Intents (interactive
 * "mark done" buttons) and notification actions — and records widget taps for the app to replay.
 * `null` in Expo Go / web / before a dev build is created.
 */
export interface SylloWidgetsNativeModule {
  setSnapshot(json: string, appGroup: string): Promise<void>;
  getSnapshot(appGroup: string): Promise<string | null>;
  reloadAll(): Promise<void>;
  /** Widget/App-Intent actions queued while the app was not running (JSON array). */
  drainPendingActions(appGroup: string): Promise<string>;
}

export const SylloWidgetsNative = requireOptionalNativeModule<SylloWidgetsNativeModule>("SylloWidgets");
