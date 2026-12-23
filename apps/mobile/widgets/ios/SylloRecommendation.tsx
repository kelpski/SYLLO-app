import { HStack, Image, Spacer, Text, VStack } from "@expo/ui/swift-ui";
import { font, foregroundStyle, lineLimit, widgetURL } from "@expo/ui/swift-ui/modifiers";
import { createWidget, type WidgetEnvironment } from "expo-widgets";

import type { SnapshotProps } from "./SylloToday";

function SylloRecommendation(props: SnapshotProps, env: WidgetEnvironment) {
  "widget";
  const s = props.snapshot;
  if (s && s.signedIn && !s.isPro) {
    return (
      <VStack spacing={4} modifiers={[widgetURL("syllo://paywall")]}>
        <Text modifiers={[font({ size: 13, weight: "semibold" }), foregroundStyle("#635BFF")]}>Syllo Pro</Text>
        <Text modifiers={[font({ size: 12 })]}>{s.labels.proOnly}</Text>
      </VStack>
    );
  }
  const dark = env.colorScheme === "dark";
  const rec = s && s.signedIn && !s.hideSensitive ? s.recommendation : null;
  return (
    <VStack alignment="leading" spacing={6} modifiers={[widgetURL(rec && rec.url ? rec.url : "syllo://")]}>
      <HStack spacing={6}>
        <Image systemName="sparkles" color="#58C4FF" size={14} />
        <Text modifiers={[font({ size: 12, weight: "semibold" }), foregroundStyle("#58C4FF")]}>{s ? s.labels.recommendation : "Syllo"}</Text>
      </HStack>
      <Text modifiers={[font({ size: 14, weight: "medium" }), foregroundStyle(dark ? "#F5F7FF" : "#111827"), lineLimit(4)]}>
        {rec ? rec.text : s ? (s.hideSensitive ? s.labels.hidden : s.labels.allDone) : ""}
      </Text>
      <Spacer />
      {rec ? <Text modifiers={[font({ size: 12, weight: "semibold" }), foregroundStyle("#635BFF")]}>{s!.labels.startFocus}</Text> : null}
    </VStack>
  );
}

export const recommendationWidget = createWidget<SnapshotProps>("SylloRecommendation", SylloRecommendation);
