import { HStack, Image, Text, VStack } from "@expo/ui/swift-ui";
import { font, foregroundStyle, lineLimit, widgetURL } from "@expo/ui/swift-ui/modifiers";
import { createWidget, type WidgetEnvironment } from "expo-widgets";

import type { SnapshotProps } from "./SylloToday";

function SylloNextLesson(props: SnapshotProps, env: WidgetEnvironment) {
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
  const l = s && s.signedIn ? s.nextLesson : null;
  if (env.widgetFamily === "accessoryInline") {
    return l ? <Text date={new Date(l.startsAt)} dateStyle="relative">{`${l.subject.name} · `}</Text> : <Text>{s ? s.labels.noLessons : "Werloo"}</Text>;
  }
  if (env.widgetFamily === "accessoryCircular") {
    return (
      <VStack spacing={0} modifiers={[widgetURL("werloo://calendar")]}>
        <Image systemName="book.closed" size={14} />
        {l ? <Text date={new Date(l.startsAt)} dateStyle="time" modifiers={[font({ size: 11, weight: "semibold" })]} /> : <Text modifiers={[font({ size: 11 })]}>—</Text>}
      </VStack>
    );
  }
  return (
    <VStack alignment="leading" spacing={2} modifiers={[widgetURL("werloo://calendar")]}>
      <Text modifiers={[font({ size: 11, weight: "semibold" }), foregroundStyle({ type: "hierarchical", style: "secondary" })]}>{s ? s.labels.nextLesson : "Werloo"}</Text>
      {l ? (
        <>
          <Text modifiers={[font({ size: 15, weight: "semibold" }), lineLimit(1)]}>{l.subject.name}</Text>
          <HStack spacing={4}>
            <Text date={new Date(l.startsAt)} dateStyle="time" modifiers={[font({ size: 12 })]} />
            {l.room ? <Text modifiers={[font({ size: 12 })]}>{`· ${s!.labels.room} ${l.room}`}</Text> : null}
          </HStack>
        </>
      ) : (
        <Text modifiers={[font({ size: 13 })]}>{s ? s.labels.noLessons : ""}</Text>
      )}
    </VStack>
  );
}

export const nextLessonWidget = createWidget<SnapshotProps>("SylloNextLesson", SylloNextLesson);
