import { Gauge, Image, Text, VStack } from "@expo/ui/swift-ui";
import { font, foregroundStyle, widgetURL } from "@expo/ui/swift-ui/modifiers";
import { createWidget, type WidgetEnvironment } from "expo-widgets";

import type { SnapshotProps } from "./SylloToday";

function SylloProgress(props: SnapshotProps, env: WidgetEnvironment) {
  "widget";
  const s = props.snapshot;
  // Premium: every widget (home and lock screen) shows a calm placeholder for free students.
  if (s && s.signedIn && !s.isPro) {
    if (env.widgetFamily === "accessoryInline") return <Text modifiers={[widgetURL("zerrlo://paywall")]}>{s.labels.premium}</Text>;
    if (env.widgetFamily === "accessoryCircular") {
      return (
        <VStack spacing={0} modifiers={[widgetURL("zerrlo://paywall")]}>
          <Image systemName="lock.fill" size={16} />
        </VStack>
      );
    }
    return (
      <VStack alignment="leading" spacing={4} modifiers={[widgetURL("zerrlo://paywall")]}>
        <Text modifiers={[font({ size: 13, weight: "semibold" }), foregroundStyle("#635BFF")]}>{s.labels.premium}</Text>
        <Text modifiers={[font({ size: 12 })]}>{s.labels.proOnly}</Text>
      </VStack>
    );
  }
  const total = s ? s.today.tasksDue + s.today.tasksCompleted : 0;
  const value = s && total > 0 ? s.today.tasksCompleted / total : 0;
  if (env.widgetFamily === "accessoryCircular") {
    return <Gauge value={value} modifiers={[widgetURL("zerrlo://")]}><Text>{`${Math.round(value * 100)}%`}</Text></Gauge>;
  }
  return (
    <VStack spacing={6} modifiers={[widgetURL("zerrlo://")]}>
      <Text modifiers={[font({ size: 12, weight: "semibold" }), foregroundStyle("#635BFF")]}>{s ? s.labels.progress : "Zerrlo"}</Text>
      <Gauge value={value} currentValueLabel={<Text>{`${Math.round(value * 100)}%`}</Text>} />
      <Text modifiers={[font({ size: 12 })]}>{s && s.signedIn ? `${s.today.tasksCompleted}/${total}` : ""}</Text>
    </VStack>
  );
}

export const progressWidget = createWidget<SnapshotProps>("SylloProgress", SylloProgress);
