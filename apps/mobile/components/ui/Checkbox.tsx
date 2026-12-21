import { useEffect } from "react";
import { Pressable, View } from "react-native";
import Animated, { Easing, useAnimatedProps, useAnimatedStyle, useSharedValue, withSpring, withTiming } from "react-native-reanimated";
import Svg, { Path } from "react-native-svg";

import { haptics } from "@/lib/haptics";
import { useTheme } from "@/lib/theme/ThemeProvider";

import { Text } from "./Text";

const AnimatedPath = Animated.createAnimatedComponent(Path);
const CHECK_LENGTH = 22; // approximate length of the check path below

export interface CheckboxProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
  /** Spoken label when there is no visible label. */
  accessibilityLabel?: string;
  /** Tint when checked (e.g. the task's subject colour). */
  color?: string;
  size?: number;
  disabled?: boolean;
  /** Completing a task: success haptic + a small "pop". */
  celebrate?: boolean;
}

/** Round completion check with an animated stroke (static when reduced motion is on). */
export function Checkbox({ checked, onChange, label, accessibilityLabel, color, size = 24, disabled, celebrate = true }: CheckboxProps) {
  const { colors, reducedMotion } = useTheme();
  const tint = color ?? colors.primary;
  const progress = useSharedValue(checked ? 1 : 0);
  const scale = useSharedValue(1);

  useEffect(() => {
    if (reducedMotion) {
      progress.value = checked ? 1 : 0;
      return;
    }
    progress.value = withTiming(checked ? 1 : 0, { duration: 260, easing: Easing.out(Easing.cubic) });
    if (checked && celebrate) {
      scale.value = 0.85;
      scale.value = withSpring(1, { damping: 10, stiffness: 260 });
    }
  }, [checked, celebrate, reducedMotion, progress, scale]);

  const boxStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
    backgroundColor: progress.value > 0.01 ? tint : "transparent",
    borderColor: progress.value > 0.01 ? tint : colors.textSubtle,
  }));
  const pathProps = useAnimatedProps(() => ({ strokeDashoffset: CHECK_LENGTH * (1 - progress.value) }));

  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked, disabled: !!disabled }}
      accessibilityLabel={accessibilityLabel ?? label}
      disabled={disabled}
      hitSlop={10}
      onPress={() => {
        const next = !checked;
        if (next && celebrate) haptics.success();
        else haptics.tap();
        onChange(next);
      }}
      style={{ flexDirection: "row", alignItems: "center", gap: 12, opacity: disabled ? 0.5 : 1 }}
    >
      <Animated.View
        style={[
          { width: size, height: size, borderRadius: size / 2, borderWidth: 2, alignItems: "center", justifyContent: "center" },
          boxStyle,
        ]}
      >
        <Svg width={size * 0.6} height={size * 0.6} viewBox="0 0 24 24">
          <AnimatedPath
            d="M5 12.5l4.5 4.5L19 7.5"
            stroke={colors.onPrimary}
            strokeWidth={3.2}
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
            strokeDasharray={CHECK_LENGTH}
            animatedProps={pathProps}
          />
        </Svg>
      </Animated.View>
      {label ? (
        <View style={{ flex: 1 }}>
          <Text variant="callout">{label}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}
