/**
 * Android widgets (Jetpack Glance via expo-widgets). Same contract as iOS; layouts are
 * serialised by the `'widget'` directive and may only use the Compose components/modifiers
 * imported here. Tapping a widget opens Zerrlo (Glance default action).
 */
import { Column, LinearProgressIndicator, Row, Spacer, Text } from "@expo/ui/jetpack-compose";
import { fillMaxSize, fillMaxWidth, paddingAll } from "@expo/ui/jetpack-compose/modifiers";
import { createWidget, type WidgetEnvironment } from "expo-widgets";

import type { WidgetSnapshot } from "../../modules/syllo-widgets/src/snapshot";

export interface SnapshotProps {
  snapshot?: WidgetSnapshot;
}

function SylloToday(props: SnapshotProps, env: WidgetEnvironment) {
  "widget";
  const s = props.snapshot;
  // Premium: free students see a calm placeholder (tapping opens the app; the paywall is in Settings).
  if (s && s.signedIn && !s.isPro) {
    return (
      <Column modifiers={[fillMaxSize(), paddingAll(12)]}>
        <Text color="#635BFF" style={{ fontWeight: "700", fontSize: 13 }}>{s.labels.premium}</Text>
        <Text color={env.colorScheme === "dark" ? "#F5F7FF" : "#111827"} style={{ fontSize: 12 }}>{s.labels.proOnly}</Text>
      </Column>
    );
  }
  const dark = env.colorScheme === "dark";
  const fg = dark ? "#F5F7FF" : "#111827";
  const muted = dark ? "#A0ABC3" : "#64748B";
  if (!s || !s.signedIn) {
    return (
      <Column modifiers={[fillMaxSize(), paddingAll(12)]}>
        <Text color="#635BFF" style={{ fontWeight: "700", fontSize: 15 }}>Zerrlo</Text>
        <Text color={fg} style={{ fontSize: 13 }}>{s ? s.labels.signIn : ""}</Text>
      </Column>
    );
  }
  const total = s.today.tasksDue + s.today.tasksCompleted;
  return (
    <Column modifiers={[fillMaxSize(), paddingAll(12)]}>
      <Row modifiers={[fillMaxWidth()]}>
        <Text color="#635BFF" style={{ fontWeight: "700", fontSize: 13 }}>{s.labels.today}</Text>
        <Spacer />
        <Text color={muted} style={{ fontSize: 12 }}>{`${s.today.tasksCompleted}/${total}`}</Text>
      </Row>
      <LinearProgressIndicator progress={total ? s.today.tasksCompleted / total : 0} color="#635BFF" modifiers={[fillMaxWidth()]} />
      {s.nextLesson ? (
        <Text color={fg} maxLines={1} style={{ fontSize: 13, fontWeight: "600" }}>{s.nextLesson.subject.name}</Text>
      ) : (
        <Text color={muted} style={{ fontSize: 12 }}>{s.labels.noLessons}</Text>
      )}
      {s.topPriorities.length === 0 ? (
        <Text color={muted} style={{ fontSize: 13 }}>{s.labels.allDone}</Text>
      ) : (
        s.topPriorities.slice(0, 3).map((t) => (
          <Text key={t.id} color={fg} maxLines={1} style={{ fontSize: 13 }}>{`• ${t.title} · ${t.dueLabel}`}</Text>
        ))
      )}
    </Column>
  );
}

export const todayWidget = createWidget<SnapshotProps>("SylloToday", SylloToday);
