import type { LucideIcon } from "lucide-react-native";
import { Pressable, type PressableProps, type StyleProp, type ViewStyle } from "react-native";

import { haptics } from "@/lib/haptics";
import { useTheme } from "@/lib/theme/ThemeProvider";

export interface IconButtonProps extends Omit<PressableProps, "style" | "children"> {
  icon: LucideIcon;
  /** Required — icon-only buttons need a spoken label. */
  accessibilityLabel: string;
  size?: number;
  variant?: "plain" | "filled" | "primary";
  color?: string;
  style?: StyleProp<ViewStyle>;
}

export function IconButton({ icon: Icon, size = 40, variant = "plain", color, onPress, style, ...rest }: IconButtonProps) {
  const { colors } = useTheme();
  const bg = variant === "primary" ? colors.primary : variant === "filled" ? colors.elevated : "transparent";
  const fg = color ?? (variant === "primary" ? colors.onPrimary : colors.text);
  return (
    <Pressable
      accessibilityRole="button"
      hitSlop={Math.max(0, (44 - size) / 2)}
      onPress={(e) => {
        haptics.tap();
        onPress?.(e);
      }}
      style={({ pressed }) => [
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: bg,
          opacity: pressed ? 0.7 : 1,
        },
        style,
      ]}
      {...rest}
    >
      <Icon size={Math.round(size * 0.5)} color={fg} strokeWidth={2} />
    </Pressable>
  );
}
