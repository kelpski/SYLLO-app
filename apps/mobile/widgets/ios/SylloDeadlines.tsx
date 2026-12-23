import { HStack, Link, Spacer, Text, VStack } from "@expo/ui/swift-ui";
import { font, foregroundStyle, lineLimit, monospacedDigit, widgetURL } from "@expo/ui/swift-ui/modifiers";
import { createWidget, type WidgetEnvironment } from "expo-widgets";

import type { SnapshotProps } from "./SylloToday";

function SylloDeadlines(props: SnapshotProps, env: WidgetEnvironment) {
  "widget";
  const s = props.snapshot;
  const dark = env.colorScheme === "dark";
  const muted = dark ? "#A0ABC3" : "#64748B";
  if (!s || !s.signedIn) return <Text modifiers={[widgetURL("syllo://")]}>{s?.labels.signIn || "Syllo"}</Text>;
  const max = env.widgetFamily === "systemLarge" ? 6 : env.widgetFamily === "accessoryRectangular" ? 2 : 3;
  const list = s.deadlines.filter((d) => s.completedIds.indexOf(d.id) < 0).slice(0, max);
  return (
    <VStack alignment="leading" spacing={6} modifiers={[widgetURL("syllo://tasks")]}>
      <Text modifiers={[font({ size: 12, weight: "semibold" }), foregroundStyle("#635BFF")]}>{s.labels.deadlines}</Text>
      {list.length === 0 ? <Text modifiers={[font({ size: 13 }), foregroundStyle(muted)]}>{s.labels.nothingDue}</Text> : null}
      {list.map((d) => (
        <Link key={d.id} destination={d.url}>
          <HStack spacing={6}>
            <Text modifiers={[font({ size: 13, weight: d.kind === "assessment" ? "semibold" : "regular" }), lineLimit(1)]}>{d.title}</Text>
            <Spacer />
            <Text modifiers={[font({ size: 12 }), foregroundStyle(d.daysLeft <= 1 ? "#FF5964" : muted), monospacedDigit()]}>{d.dueLabel}</Text>
          </HStack>
        </Link>
      ))}
      <Spacer />
    </VStack>
  );
}

export const deadlinesWidget = createWidget<SnapshotProps>("SylloDeadlines", SylloDeadlines);
