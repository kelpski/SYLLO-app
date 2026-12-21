import { Plus } from "lucide-react-native";
import { Pressable } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { TAB_BAR_HEIGHT } from "@/components/navigation/TabBar";
import { haptics } from "@/lib/haptics";
import { useT } from "@/lib/i18n";
import { useTheme } from "@/lib/theme/ThemeProvider";

import { useQuickAdd } from "./QuickAddProvider";

/** Floating "+" that sits above the tab bar's right edge, never overlapping its targets. */
export function QuickAddButton() {
  const { open } = useQuickAdd();
  const t = useT();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("quickAdd.open")}
      onPress={() => {
        haptics.press();
        open();
      }}
      style={({ pressed }) => ({
        position: "absolute",
        right: 20,
        bottom: Math.max(insets.bottom, 12) + TAB_BAR_HEIGHT + 14,
        width: 52,
        height: 52,
        borderRadius: 18,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: pressed ? colors.primaryPressed : colors.primary,
        shadowColor: colors.primary,
        shadowOpacity: 0.4,
        shadowRadius: 14,
        shadowOffset: { width: 0, height: 6 },
        elevation: 8,
        transform: [{ scale: pressed ? 0.96 : 1 }],
      })}
    >
      <Plus size={24} color={colors.onPrimary} strokeWidth={2.4} />
    </Pressable>
  );
}
