import { CircularProgressIndicator, Column, Text } from "@expo/ui/jetpack-compose";
import { fillMaxSize, paddingAll } from "@expo/ui/jetpack-compose/modifiers";
import { createWidget, type WidgetEnvironment } from "expo-widgets";

import type { SnapshotProps } from "./SylloToday";

function SylloProgress(props: SnapshotProps, env: WidgetEnvironment) {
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
  const fg = env.colorScheme === "dark" ? "#F5F7FF" : "#111827";
  const total = s ? s.today.tasksDue + s.today.tasksCompleted : 0;
  const value = s && total ? s.today.tasksCompleted / total : 0;
  return (
    <Column modifiers={[fillMaxSize(), paddingAll(12)]}>
      <Text color="#635BFF" style={{ fontWeight: "700", fontSize: 13 }}>{s ? s.labels.progress : "Zerrlo"}</Text>
      <CircularProgressIndicator progress={value} color="#635BFF" />
      <Text color={fg} style={{ fontSize: 14, fontWeight: "600" }}>{`${Math.round(value * 100)}%`}</Text>
    </Column>
  );
}

export const progressWidget = createWidget<SnapshotProps>("SylloProgress", SylloProgress);
