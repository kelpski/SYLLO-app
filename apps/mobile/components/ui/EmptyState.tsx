import type { LucideIcon } from "lucide-react-native";
import { View } from "react-native";

import { useTheme } from "@/lib/theme/ThemeProvider";

import { Button } from "./Button";
import { Text } from "./Text";

export interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  body?: string;
  action?: { label: string; onPress: () => void; icon?: LucideIcon };
  tone?: "default" | "warning";
}

export function EmptyState({ icon: Icon, title, body, action, tone = "default" }: EmptyStateProps) {
  const { colors } = useTheme();
  const tint = tone === "warning" ? colors.warning : colors.primary;
  return (
    <View style={{ alignItems: "center", paddingVertical: 40, paddingHorizontal: 24, gap: 12 }}>
      <View
        style={{
          width: 64,
          height: 64,
          borderRadius: 22,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: `${tint}1F`,
        }}
      >
        <Icon size={28} color={tint} strokeWidth={1.75} />
      </View>
      <Text variant="title3" align="center">
        {title}
      </Text>
      {body ? (
        <Text variant="callout" tone="muted" align="center" style={{ maxWidth: 320 }}>
          {body}
        </Text>
      ) : null}
      {action ? <Button title={action.label} icon={action.icon} onPress={action.onPress} style={{ marginTop: 8 }} /> : null}
    </View>
  );
}
