import { Gauge, Text, VStack } from "@expo/ui/swift-ui";
import { font, foregroundStyle, widgetURL } from "@expo/ui/swift-ui/modifiers";
import { createWidget, type WidgetEnvironment } from "expo-widgets";

import type { SnapshotProps } from "./SylloToday";

function SylloProgress(props: SnapshotProps, env: WidgetEnvironment) {
  "widget";
  const s = props.snapshot;
  const total = s ? s.today.tasksDue + s.today.tasksCompleted : 0;
  const value = s && total > 0 ? s.today.tasksCompleted / total : 0;
  if (env.widgetFamily === "accessoryCircular") {
    return <Gauge value={value} modifiers={[widgetURL("syllo://")]}><Text>{`${Math.round(value * 100)}%`}</Text></Gauge>;
  }
  return (
    <VStack spacing={6} modifiers={[widgetURL("syllo://")]}>
      <Text modifiers={[font({ size: 12, weight: "semibold" }), foregroundStyle("#635BFF")]}>{s ? s.labels.progress : "Syllo"}</Text>
      <Gauge value={value} currentValueLabel={<Text>{`${Math.round(value * 100)}%`}</Text>} />
      <Text modifiers={[font({ size: 12 })]}>{s && s.signedIn ? `${s.today.tasksCompleted}/${total}` : ""}</Text>
    </VStack>
  );
}

export const progressWidget = createWidget<SnapshotProps>("SylloProgress", SylloProgress);
