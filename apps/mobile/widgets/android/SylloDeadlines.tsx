import { Column, Row, Spacer, Text } from "@expo/ui/jetpack-compose";
import { fillMaxSize, fillMaxWidth, paddingAll } from "@expo/ui/jetpack-compose/modifiers";
import { createWidget, type WidgetEnvironment } from "expo-widgets";

import type { SnapshotProps } from "./SylloToday";

function SylloDeadlines(props: SnapshotProps, env: WidgetEnvironment) {
  "widget";
  const s = props.snapshot;
  // Premium: free students see a calm placeholder (tapping opens the app; the paywall is in Settings).
  // Free plan: this widget stays unlocked and shows only the next test (`freeNextTest`).
  if (s && s.signedIn && !s.isPro && !s.freeNextTest) {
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
  if (!s || !s.signedIn) return <Text color={fg}>{s ? s.labels.signIn : "Werloo"}</Text>;
  return (
    <Column modifiers={[fillMaxSize(), paddingAll(12)]}>
      <Text color="#635BFF" style={{ fontWeight: "700", fontSize: 13 }}>{!s.isPro && s.freeNextTest ? s.labels.nextTest || s.labels.deadlines : s.labels.deadlines}</Text>
      {s.deadlines.length === 0 ? <Text color={muted} style={{ fontSize: 13 }}>{s.labels.nothingDue}</Text> : null}
      {s.deadlines.slice(0, 4).map((d) => (
        <Row key={d.id} modifiers={[fillMaxWidth()]}>
          <Text color={fg} maxLines={1} style={{ fontSize: 13, fontWeight: d.kind === "assessment" ? "700" : "400" }}>{d.title}</Text>
          <Spacer />
          <Text color={d.daysLeft <= 1 ? "#FF5964" : muted} style={{ fontSize: 12 }}>{d.dueLabel}</Text>
        </Row>
      ))}
    </Column>
  );
}

export const deadlinesWidget = createWidget<SnapshotProps>("SylloDeadlines", SylloDeadlines);
