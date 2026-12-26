/**
 * Publishes the widget snapshot to every surface:
 *  1. raw JSON → App Group / SharedPreferences (native module, for App Intents & actions);
 *  2. props → `expo-widgets` widgets (`Widget.updateSnapshot`) which re-render WidgetKit /
 *     Jetpack Glance layouts written in JSX (`widgets/*.tsx`, stage 2).
 *
 * Both are optional at runtime: in Expo Go, on web, or when widgets are disabled in the build
 * (`SYLLO_WIDGETS` unset) publishing is a no-op that reports what was skipped.
 */
import { ignoreFailure } from "../../../lib/ignoreFailure";
import { prepareSnapshot, serializeSnapshot, type WidgetSnapshot } from "./snapshot";
import { SylloWidgetsNative } from "./SylloWidgetsModule";

/** Minimal shape of an `expo-widgets` Widget instance we need (keeps this file testable). */
export interface SnapshotTarget {
  updateSnapshot(props: { snapshot: WidgetSnapshot }): void;
}

const targets = new Map<string, SnapshotTarget>();

/** Called by `widgets/*.tsx` (stage 2) after `createWidget(name, layout)`. */
export function registerWidgetTarget(name: string, target: SnapshotTarget): void {
  targets.set(name, target);
}

export interface PublishResult {
  nativeStore: "written" | "unavailable" | "failed";
  widgetsUpdated: string[];
  errors: string[];
}

export async function publishWidgetSnapshot(
  snapshot: WidgetSnapshot,
  opts: { appGroup: string; hiddenTaskLabel: string },
): Promise<PublishResult> {
  const prepared = prepareSnapshot(snapshot, { hiddenTask: opts.hiddenTaskLabel });
  const result: PublishResult = { nativeStore: "unavailable", widgetsUpdated: [], errors: [] };

  if (SylloWidgetsNative) {
    try {
      await SylloWidgetsNative.setSnapshot(serializeSnapshot(prepared), opts.appGroup);
      result.nativeStore = "written";
    } catch (e) {
      result.nativeStore = "failed";
      result.errors.push(e instanceof Error ? e.message : String(e));
    }
  }

  for (const [name, target] of targets) {
    try {
      target.updateSnapshot({ snapshot: prepared });
      result.widgetsUpdated.push(name);
    } catch (e) {
      result.errors.push(`${name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  if (SylloWidgetsNative && result.nativeStore === "written") {
    await ignoreFailure(SylloWidgetsNative.reloadAll(), "reload widgets; they refresh on their own timeline anyway");
  }
  return result;
}

/** Widget taps / App Intents recorded while the app was closed. */
export interface PendingWidgetAction {
  id: string;
  type: "complete_task" | "start_focus" | "open";
  taskId?: string;
  at: string;
}

export async function drainPendingWidgetActions(appGroup: string): Promise<PendingWidgetAction[]> {
  if (!SylloWidgetsNative) return [];
  try {
    const parsed = JSON.parse(await SylloWidgetsNative.drainPendingActions(appGroup)) as unknown;
    return Array.isArray(parsed) ? (parsed as PendingWidgetAction[]) : [];
  } catch {
    return [];
  }
}
