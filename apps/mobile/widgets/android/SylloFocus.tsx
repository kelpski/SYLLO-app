import { Column, Text } from "@expo/ui/jetpack-compose";
import { fillMaxSize, paddingAll } from "@expo/ui/jetpack-compose/modifiers";
import { createWidget, type WidgetEnvironment } from "expo-widgets";

import type { SnapshotProps } from "./SylloToday";

function SylloFocus(props: SnapshotProps, env: WidgetEnvironment) {
  "widget";
  const s = props.snapshot;
  const fg = env.colorScheme === "dark" ? "#F5F7FF" : "#111827";
  const f = s && s.signedIn ? s.activeFocusSession : null;
  if (s && s.signedIn && !s.isPro) {
    return (
      <Column modifiers={[fillMaxSize(), paddingAll(12)]}>
        <Text color="#635BFF" style={{ fontWeight: "700", fontSize: 13 }}>Syllo Pro</Text>
        <Text color={fg} style={{ fontSize: 12 }}>{s.labels.proOnly}</Text>
      </Column>
    );
  }
  return (
    <Column modifiers={[fillMaxSize(), paddingAll(12)]}>
      <Text color="#635BFF" style={{ fontWeight: "700", fontSize: 13 }}>{s ? s.labels.focus : "Syllo"}</Text>
      <Text color={fg} maxLines={2} style={{ fontSize: 14 }}>{f ? f.taskTitle ?? s!.labels.focus : s ? s.labels.startFocus : ""}</Text>
    </Column>
  );
}

export const focusWidget = createWidget<SnapshotProps>("SylloFocus", SylloFocus);
