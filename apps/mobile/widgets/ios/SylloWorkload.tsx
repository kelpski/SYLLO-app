import { HStack, Image, Rectangle, Spacer, Text, VStack } from "@expo/ui/swift-ui";
import { font, foregroundStyle, frame, widgetURL } from "@expo/ui/swift-ui/modifiers";
import { createWidget, type WidgetEnvironment } from "expo-widgets";

import type { SnapshotProps } from "./SylloToday";

function SylloWorkload(props: SnapshotProps, env: WidgetEnvironment) {
  "widget";
  const s = props.snapshot;
  // Premium: every widget (home and lock screen) shows a calm placeholder for free students.
  if (s && s.signedIn && !s.isPro) {
    if (env.widgetFamily === "accessoryInline") return <Text modifiers={[widgetURL("werloo://paywall")]}>{s.labels.premium}</Text>;
    if (env.widgetFamily === "accessoryCircular") {
      return (
        <VStack spacing={0} modifiers={[widgetURL("werloo://paywall")]}>
          <Image systemName="lock.fill" size={16} />
        </VStack>
      );
    }
    return (
      <VStack alignment="leading" spacing={4} modifiers={[widgetURL("werloo://paywall")]}>
        <Text modifiers={[font({ size: 13, weight: "semibold" }), foregroundStyle("#635BFF")]}>{s.labels.premium}</Text>
        <Text modifiers={[font({ size: 12 })]}>{s.labels.proOnly}</Text>
      </VStack>
    );
  }
  const muted = env.colorScheme === "dark" ? "#A0ABC3" : "#64748B";
  const days = s && s.signedIn ? s.weeklyWorkload : [];
  const max = Math.max(60, ...days.map((d) => d.minutes));
  const color = (l: string) => (l === "overloaded" ? "#FF5964" : l === "heavy" ? "#F5B942" : l === "moderate" ? "#635BFF" : "#B8A5FF");
  return (
    <VStack alignment="leading" spacing={6} modifiers={[widgetURL("werloo://insights")]}>
      <Text modifiers={[font({ size: 12, weight: "semibold" }), foregroundStyle("#635BFF")]}>{s ? s.labels.workload : "Werloo"}</Text>
      <Spacer />
      <HStack spacing={6} alignment="bottom">
        {days.map((d) => (
          <VStack key={d.date} spacing={3}>
            <Rectangle modifiers={[foregroundStyle(color(d.level)), frame({ width: 14, height: Math.max(3, (d.minutes / max) * 60) })]} />
            <Text modifiers={[font({ size: 10 }), foregroundStyle(muted)]}>{d.label}</Text>
          </VStack>
        ))}
      </HStack>
    </VStack>
  );
}

export const workloadWidget = createWidget<SnapshotProps>("SylloWorkload", SylloWorkload);
