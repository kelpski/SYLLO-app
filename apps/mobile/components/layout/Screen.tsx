import type { ReactNode } from "react";
import { RefreshControl, ScrollView, View, type StyleProp, type ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useTheme } from "@/lib/theme/ThemeProvider";

/** Space reserved at the bottom of tab screens for the floating tab bar. */
export const TAB_BAR_CLEARANCE = 112;

export interface ScreenProps {
  children: ReactNode;
  scroll?: boolean;
  /** Tab screens leave room for the floating tab bar. */
  withTabBar?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
  contentStyle?: StyleProp<ViewStyle>;
  /** Apply the top safe-area inset (false when a native header is shown). */
  edgeTop?: boolean;
}

export function Screen({ children, scroll = true, withTabBar, refreshing, onRefresh, contentStyle, edgeTop = true }: ScreenProps) {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const padding: ViewStyle = {
    paddingTop: edgeTop ? insets.top + 12 : 12,
    paddingBottom: (withTabBar ? TAB_BAR_CLEARANCE : 24) + insets.bottom,
    paddingHorizontal: 20,
    gap: 16,
  };
  if (!scroll) return <View style={[{ flex: 1, backgroundColor: colors.background }, padding, contentStyle]}>{children}</View>;
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={[padding, contentStyle]}
      keyboardShouldPersistTaps="handled"
      contentInsetAdjustmentBehavior="never"
      refreshControl={
        onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={colors.primary} /> : undefined
      }
    >
      {children}
    </ScrollView>
  );
}
