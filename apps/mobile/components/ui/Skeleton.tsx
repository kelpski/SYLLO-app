import { useEffect } from "react";
import { View, type DimensionValue, type StyleProp, type ViewStyle } from "react-native";
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from "react-native-reanimated";

import { useTheme } from "@/lib/theme/ThemeProvider";
import { radii } from "@/theme/tokens";

export interface SkeletonProps {
  width?: DimensionValue;
  height?: number;
  radius?: number;
  style?: StyleProp<ViewStyle>;
}

/** Shimmering placeholder. Hidden from screen readers; static when reduced motion is on. */
export function Skeleton({ width = "100%", height = 16, radius = radii.sm, style }: SkeletonProps) {
  const { colors, reducedMotion } = useTheme();
  const t = useSharedValue(0);

  useEffect(() => {
    if (reducedMotion) return;
    t.value = withRepeat(withTiming(1, { duration: 1200, easing: Easing.inOut(Easing.ease) }), -1, false);
    return () => cancelAnimation(t);
  }, [reducedMotion, t]);

  const shimmer = useAnimatedStyle(() => ({
    transform: [{ translateX: -200 + t.value * 600 }],
    opacity: 0.55,
  }));

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[{ width, height, borderRadius: radius, backgroundColor: colors.elevated, overflow: "hidden" }, style]}
    >
      {reducedMotion ? null : (
        <Animated.View style={[{ position: "absolute", top: 0, bottom: 0, width: 120, backgroundColor: colors.border }, shimmer]} />
      )}
    </View>
  );
}

/** A card-shaped group of skeleton lines for list loading states. */
export function SkeletonCard() {
  const { colors } = useTheme();
  return (
    <View style={{ gap: 10, padding: 16, borderRadius: radii.lg, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
      <Skeleton width="45%" height={14} />
      <Skeleton width="85%" height={18} />
      <Skeleton width="30%" height={12} />
    </View>
  );
}
