import { HStack, Image, Spacer, Text, VStack } from "@expo/ui/swift-ui";
import { font, foregroundStyle, lineLimit, monospacedDigit, widgetURL } from "@expo/ui/swift-ui/modifiers";
import { createWidget, type WidgetEnvironment } from "expo-widgets";

import type { SnapshotProps } from "./SylloToday";

function SylloFocus(props: SnapshotProps, env: WidgetEnvironment) {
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
  const f = s && s.signedIn ? s.activeFocusSession : null;
  const fg = env.colorScheme === "dark" ? "#F5F7FF" : "#111827";
  return (
    <VStack alignment="leading" spacing={6} modifiers={[widgetURL("zerrlo://focus")]}>
      <HStack spacing={6}>
        <Image systemName="timer" color="#635BFF" size={14} />
        <Text modifiers={[font({ size: 12, weight: "semibold" }), foregroundStyle("#635BFF")]}>{s ? s.labels.focus : "Zerrlo"}</Text>
      </HStack>
      <Spacer />
      {f && f.status !== "paused" && f.endsAt ? (
        <Text date={new Date(f.endsAt)} dateStyle="timer" modifiers={[font({ size: 30, weight: "semibold", design: "rounded" }), foregroundStyle(fg), monospacedDigit()]} />
      ) : (
        <Image systemName={f ? "pause.circle" : "play.circle.fill"} color="#635BFF" size={34} />
      )}
      <Text modifiers={[font({ size: 12 }), lineLimit(1)]}>{f ? f.taskTitle ?? "" : s ? s.labels.startFocus : ""}</Text>
    </VStack>
  );
}

export const focusWidget = createWidget<SnapshotProps>("SylloFocus", SylloFocus);
