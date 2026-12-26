import { HStack, Image, Link, Spacer, Text, VStack } from "@expo/ui/swift-ui";
import { font, foregroundStyle, lineLimit, monospacedDigit, widgetURL } from "@expo/ui/swift-ui/modifiers";
import { createWidget, type WidgetEnvironment } from "expo-widgets";

import type { SnapshotProps } from "./SylloToday";

function SylloDeadlines(props: SnapshotProps, env: WidgetEnvironment) {
  "widget";
  const s = props.snapshot;
  // Premium: every widget (home and lock screen) shows a calm placeholder for free students.
  // Free plan: this widget stays unlocked and shows only the next test (`freeNextTest`).
  if (s && s.signedIn && !s.isPro && !s.freeNextTest) {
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
  const dark = env.colorScheme === "dark";
  const muted = dark ? "#A0ABC3" : "#64748B";
  if (!s || !s.signedIn) return <Text modifiers={[widgetURL("werloo://")]}>{s?.labels.signIn || "Werloo"}</Text>;
  const max = env.widgetFamily === "systemLarge" ? 6 : env.widgetFamily === "accessoryRectangular" ? 2 : 3;
  const list = s.deadlines.filter((d) => s.completedIds.indexOf(d.id) < 0).slice(0, max);
  return (
    <VStack alignment="leading" spacing={6} modifiers={[widgetURL("werloo://tasks")]}>
      <Text modifiers={[font({ size: 12, weight: "semibold" }), foregroundStyle("#635BFF")]}>{!s.isPro && s.freeNextTest ? s.labels.nextTest || s.labels.deadlines : s.labels.deadlines}</Text>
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
