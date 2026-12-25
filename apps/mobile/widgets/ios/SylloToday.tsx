/**
 * iOS widgets are JSX layouts compiled by the `'widget'` directive and rendered by expo-widgets'
 * SwiftUI runtime. Each layout function is self-contained (it is serialised): it may only use
 * the SwiftUI components/modifiers imported here, its props and environment.
 */
import { Button, Gauge, HStack, Image, Link, Spacer, Text, VStack } from "@expo/ui/swift-ui";
import { font, foregroundStyle, frame, lineLimit, monospacedDigit, padding, widgetURL } from "@expo/ui/swift-ui/modifiers";
import { createWidget, type WidgetEnvironment } from "expo-widgets";

import type { WidgetSnapshot } from "../../modules/syllo-widgets/src/snapshot";

export interface SnapshotProps {
  snapshot?: WidgetSnapshot;
}

function SylloToday(props: SnapshotProps, env: WidgetEnvironment) {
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
  const dark = env.colorScheme === "dark";
  const fg = dark ? "#F5F7FF" : "#111827";
  const muted = dark ? "#A0ABC3" : "#64748B";
  if (!s || !s.signedIn) {
    return (
      <VStack spacing={6} modifiers={[widgetURL("werloo://")]}>
        <Image systemName="checklist" color="#635BFF" size={28} />
        <Text modifiers={[font({ size: 13, weight: "semibold" }), foregroundStyle(fg)]}>{s?.labels.signIn || "Werloo"}</Text>
      </VStack>
    );
  }
  const done = s.completedIds;
  const tasks = s.topPriorities.filter((t) => done.indexOf(t.id) < 0);
  const small = env.widgetFamily === "systemSmall";
  const max = env.widgetFamily === "systemLarge" ? 5 : small ? 1 : 3;
  const progress = s.today.tasksDue + s.today.tasksCompleted > 0 ? s.today.tasksCompleted / (s.today.tasksDue + s.today.tasksCompleted) : 0;
  return (
    <VStack alignment="leading" spacing={8} modifiers={[widgetURL("werloo://")]}>
      <HStack spacing={8}>
        <Text modifiers={[font({ size: 12, weight: "semibold" }), foregroundStyle("#635BFF")]}>{s.labels.today}</Text>
        <Spacer />
        <Gauge value={progress} modifiers={[frame({ width: 28, height: 28 })]} />
      </HStack>
      {s.nextLesson ? (
        <HStack spacing={6}>
          <Image systemName="clock" color={s.nextLesson.subject.color} size={12} />
          <Text modifiers={[font({ size: 13, weight: "semibold" }), foregroundStyle(fg), lineLimit(1)]}>{s.nextLesson.subject.name}</Text>
          <Text date={new Date(s.nextLesson.startsAt)} dateStyle="time" modifiers={[font({ size: 12 }), foregroundStyle(muted), monospacedDigit()]} />
        </HStack>
      ) : (
        <Text modifiers={[font({ size: 12 }), foregroundStyle(muted)]}>{s.labels.noLessons}</Text>
      )}
      {tasks.length === 0 ? (
        <Text modifiers={[font({ size: 13 }), foregroundStyle(muted)]}>{s.labels.allDone}</Text>
      ) : (
        tasks.slice(0, max).map((t) => (
          <HStack key={t.id} spacing={6}>
            <Button
              target={`complete:${t.id}`}
              onPress={() => ({ snapshot: { ...s, completedIds: [...s.completedIds, t.id] } })}
              systemImage="circle"
            />
            <Link destination={t.url}>
              <VStack alignment="leading" spacing={1}>
                <Text modifiers={[font({ size: 13, weight: "medium" }), foregroundStyle(fg), lineLimit(1)]}>{t.title}</Text>
                <Text modifiers={[font({ size: 11 }), foregroundStyle(t.subject ? t.subject.color : muted), lineLimit(1)]}>{t.dueLabel}</Text>
              </VStack>
            </Link>
          </HStack>
        ))
      )}
      <Spacer />
      {small ? null : (
        <Text modifiers={[font({ size: 10 }), foregroundStyle(muted), padding({ top: 2 })]}>
          {`${s.today.tasksDue} ${s.labels.tasksLeft}`}
        </Text>
      )}
    </VStack>
  );
}

export const todayWidget = createWidget<SnapshotProps>("SylloToday", SylloToday);
