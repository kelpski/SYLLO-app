import { Cloud, CloudCheck, CloudOff, RefreshCw, CircleExclamationPoint } from "lucide-react-native";
import { View } from "react-native";

import { Text } from "@/components/ui";
import { useT } from "@/lib/i18n";
import { useSyncStatus } from "@/lib/offline/OfflineProvider";
import { useTheme } from "@/lib/theme/ThemeProvider";

/** Compact sync indicator (offline / syncing / pending / conflict / error / up to date). */
export function SyncStatusPill() {
  const s = useSyncStatus();
  const t = useT();
  const { colors } = useTheme();
  const map = {
    offline: { Icon: CloudOff, color: colors.warning, label: t("sync.offline") },
    syncing: { Icon: RefreshCw, color: colors.info, label: t("sync.syncing") },
    pending: { Icon: Cloud, color: colors.textMuted, label: t("sync.pending", { count: s.pendingCount }) },
    conflict: { Icon: CircleExclamationPoint, color: colors.warning, label: t("sync.conflict") },
    error: { Icon: CircleExclamationPoint, color: colors.danger, label: t("sync.error") },
    synced: { Icon: CloudCheck, color: colors.success, label: t("sync.synced") },
  } as const;
  const { Icon, color, label } = map[s.state];
  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={label}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        alignSelf: "flex-start",
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 999,
        backgroundColor: colors.card,
        borderWidth: 1,
        borderColor: colors.border,
      }}
    >
      <Icon size={14} color={color} strokeWidth={2} />
      <Text variant="caption" tone="muted">
        {label}
      </Text>
    </View>
  );
}
