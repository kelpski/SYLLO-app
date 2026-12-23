import type { PriorityLevel } from "@syllo/types";
import { View } from "react-native";

import { useT } from "@/lib/i18n";
import { useTheme } from "@/lib/theme/ThemeProvider";
import { palette } from "@/theme/tokens";

import { Text } from "./Text";

const COLOR: Record<PriorityLevel, string> = {
  critical: palette.coral,
  high: palette.amber,
  medium: palette.sky,
  low: palette.mint,
};

/** Priority pill (critical/high/medium/low) with text — colour is never the only signal. */
export function PriorityBadge({ level, compact }: { level: PriorityLevel; compact?: boolean }) {
  const t = useT();
  const { isDark } = useTheme();
  const c = COLOR[level];
  return (
    <View
      accessibilityLabel={t(`priority.levels.${level}`)}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        alignSelf: "flex-start",
        paddingHorizontal: compact ? 6 : 8,
        paddingVertical: compact ? 2 : 3,
        borderRadius: 999,
        backgroundColor: `${c}${isDark ? "2E" : "24"}`,
      }}
    >
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: c }} />
      <Text variant="caption" style={{ color: isDark ? c : undefined }}>
        {t(`priority.levels.${level}`)}
      </Text>
    </View>
  );
}
