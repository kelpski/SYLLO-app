/** Web / unsupported platforms: no widgets. */
import type { SnapshotTarget } from "../modules/syllo-widgets";

export const WIDGET_NAMES: readonly string[] = [];
export function widgetTargets(): Record<string, SnapshotTarget & { getTimeline?: () => Promise<{ props: unknown }[]> }> {
  return {};
}
