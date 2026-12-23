import { HStack, Image, Text, VStack } from "@expo/ui/swift-ui";
import { font, foregroundStyle, lineLimit, widgetURL } from "@expo/ui/swift-ui/modifiers";
import { createWidget, type WidgetEnvironment } from "expo-widgets";

import type { SnapshotProps } from "./SylloToday";

function SylloNextLesson(props: SnapshotProps, env: WidgetEnvironment) {
  "widget";
  const s = props.snapshot;
  const l = s && s.signedIn ? s.nextLesson : null;
  if (env.widgetFamily === "accessoryInline") {
    return l ? <Text date={new Date(l.startsAt)} dateStyle="relative">{`${l.subject.name} · `}</Text> : <Text>{s ? s.labels.noLessons : "Syllo"}</Text>;
  }
  if (env.widgetFamily === "accessoryCircular") {
    return (
      <VStack spacing={0} modifiers={[widgetURL("syllo://calendar")]}>
        <Image systemName="book.closed" size={14} />
        {l ? <Text date={new Date(l.startsAt)} dateStyle="time" modifiers={[font({ size: 11, weight: "semibold" })]} /> : <Text modifiers={[font({ size: 11 })]}>—</Text>}
      </VStack>
    );
  }
  return (
    <VStack alignment="leading" spacing={2} modifiers={[widgetURL("syllo://calendar")]}>
      <Text modifiers={[font({ size: 11, weight: "semibold" }), foregroundStyle({ type: "hierarchical", style: "secondary" })]}>{s ? s.labels.nextLesson : "Syllo"}</Text>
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
