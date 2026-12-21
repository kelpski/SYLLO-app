import type { LucideIcon } from "lucide-react-native";
import { ActivityIndicator, Pressable, View, type PressableProps, type StyleProp, type ViewStyle } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";

import { haptics } from "@/lib/haptics";
import { useTheme } from "@/lib/theme/ThemeProvider";
import { motion, radii } from "@/theme/tokens";

import { Text } from "./Text";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "lg";

export interface ButtonProps extends Omit<PressableProps, "children" | "style"> {
  title: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  icon?: LucideIcon;
  fullWidth?: boolean;
  haptic?: "tap" | "press" | "none";
  style?: StyleProp<ViewStyle>;
}

const HEIGHT: Record<ButtonSize, number> = { sm: 36, md: 48, lg: 54 };

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export function Button({
  title,
  variant = "primary",
  size = "md",
  loading = false,
  disabled,
  icon: Icon,
  fullWidth,
  haptic = "tap",
  onPress,
  style,
  ...rest
}: ButtonProps) {
  const { colors, reducedMotion } = useTheme();
  const scale = useSharedValue(1);
  const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  const inactive = disabled || loading;

  const bg =
    variant === "primary" ? colors.primary : variant === "danger" ? colors.danger : variant === "secondary" ? colors.elevated : "transparent";
  const fg = variant === "primary" || variant === "danger" ? colors.onPrimary : variant === "ghost" ? colors.primary : colors.text;

  return (
    <AnimatedPressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!inactive, busy: loading }}
      accessibilityLabel={title}
      disabled={inactive}
      onPressIn={() => {
        if (!reducedMotion) scale.value = withSpring(0.97, motion.spring);
      }}
      onPressOut={() => {
        scale.value = withSpring(1, motion.spring);
      }}
      onPress={(e) => {
        if (haptic !== "none") haptics[haptic]();
        onPress?.(e);
      }}
      hitSlop={size === "sm" ? 6 : 0}
      style={[
        {
          height: HEIGHT[size],
          paddingHorizontal: size === "sm" ? 14 : 20,
          borderRadius: radii.md,
          backgroundColor: bg,
          borderWidth: variant === "secondary" ? 1 : 0,
          borderColor: colors.border,
          opacity: inactive && !loading ? 0.5 : 1,
          alignSelf: fullWidth ? "stretch" : "auto",
          alignItems: "center",
          justifyContent: "center",
        },
        animated,
        style,
      ]}
      {...rest}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          {Icon ? <Icon size={size === "sm" ? 16 : 18} color={fg} strokeWidth={2} /> : null}
          <Text variant={size === "sm" ? "callout" : "bodyStrong"} style={{ color: fg }} numberOfLines={1}>
            {title}
          </Text>
        </View>
      )}
    </AnimatedPressable>
  );
}
