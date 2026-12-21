import { Pressable, View, type PressableProps, type StyleProp, type ViewProps, type ViewStyle } from "react-native";

import { haptics } from "@/lib/haptics";
import { useTheme } from "@/lib/theme/ThemeProvider";
import { radii } from "@/theme/tokens";

export interface CardProps extends ViewProps {
  elevated?: boolean;
  padded?: boolean;
  className?: string;
}

function useCardStyle(elevated?: boolean, padded = true): ViewStyle {
  const { colors, isDark } = useTheme();
  return {
    backgroundColor: elevated ? colors.elevated : colors.card,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: padded ? 16 : 0,
    ...(isDark
      ? null
      : { shadowColor: "#111827", shadowOpacity: 0.05, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 1 }),
  };
}

export function Card({ elevated, padded, style, ...rest }: CardProps) {
  const base = useCardStyle(elevated, padded);
  return <View style={[base, style]} {...rest} />;
}

export interface PressableCardProps extends Omit<PressableProps, "style"> {
  elevated?: boolean;
  padded?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function PressableCard({ elevated, padded, style, onPress, ...rest }: PressableCardProps) {
  const base = useCardStyle(elevated, padded);
  return (
    <Pressable
      accessibilityRole="button"
      onPress={(e) => {
        haptics.tap();
        onPress?.(e);
      }}
      style={({ pressed }) => [base, { opacity: pressed ? 0.85 : 1 }, style]}
      {...rest}
    />
  );
}
