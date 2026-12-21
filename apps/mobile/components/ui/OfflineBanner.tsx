import { CloudOff } from "lucide-react-native";
import Animated, { FadeInUp, FadeOutUp } from "react-native-reanimated";

import { useT } from "@/lib/i18n";
import { useSyncStatus } from "@/lib/offline/OfflineProvider";
import { useTheme } from "@/lib/theme/ThemeProvider";
import { radii } from "@/theme/tokens";

import { Text } from "./Text";

/** Shown while the device is offline. Explains that changes are kept locally. */
export function OfflineBanner() {
  const status = useSyncStatus();
  const t = useT();
  const { colors, reducedMotion } = useTheme();
  if (status.online) return null;
  return (
    <Animated.View
      entering={reducedMotion ? undefined : FadeInUp.duration(220)}
      exiting={reducedMotion ? undefined : FadeOutUp.duration(180)}
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        padding: 12,
        borderRadius: radii.md,
        backgroundColor: colors.elevated,
        borderWidth: 1,
        borderColor: colors.border,
      }}
    >
      <CloudOff size={18} color={colors.warning} />
      <Text variant="footnote" tone="muted" style={{ flex: 1 }}>
        {t("common.offline")}
      </Text>
    </Animated.View>
  );
}
