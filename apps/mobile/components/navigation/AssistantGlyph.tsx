import { useEffect } from "react";
import { View } from "react-native";
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import Svg, { Defs, Path, RadialGradient, Rect, Stop } from "react-native-svg";

import { palette } from "@/theme/tokens";

/**
 * The Werloo AI mark: an indigo→lavender orb with a four-point spark that slowly "breathes",
 * and a soft glow. Completely static when reduced motion is enabled.
 */
export function AssistantGlyph({ size = 56, focused, reducedMotion }: { size?: number; focused: boolean; reducedMotion: boolean }) {
  const pulse = useSharedValue(0);
  const spin = useSharedValue(0);

  useEffect(() => {
    if (reducedMotion) {
      cancelAnimation(pulse);
      cancelAnimation(spin);
      pulse.value = 0.5;
      spin.value = 0;
      return;
    }
    pulse.value = withRepeat(withTiming(1, { duration: 2400, easing: Easing.inOut(Easing.sin) }), -1, true);
    spin.value = withRepeat(withTiming(1, { duration: 14000, easing: Easing.linear }), -1, false);
    return () => {
      cancelAnimation(pulse);
      cancelAnimation(spin);
    };
  }, [reducedMotion, pulse, spin]);

  const glow = useAnimatedStyle(() => ({
    opacity: (focused ? 0.55 : 0.32) + pulse.value * 0.25,
    transform: [{ scale: 1 + pulse.value * 0.14 }],
  }));
  const spark = useAnimatedStyle(() => ({
    transform: [{ rotate: `${spin.value * 360}deg` }, { scale: 0.92 + pulse.value * 0.1 }],
  }));

  const glowSize = size + 22;
  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      <Animated.View
        pointerEvents="none"
        style={[
          {
            position: "absolute",
            width: glowSize,
            height: glowSize,
            borderRadius: glowSize / 2,
            backgroundColor: palette.lavender,
            shadowColor: palette.primary,
            shadowOpacity: 0.9,
            shadowRadius: 16,
            shadowOffset: { width: 0, height: 0 },
          },
          glow,
        ]}
      />
      <Svg width={size} height={size} style={{ position: "absolute" }}>
        <Defs>
          <RadialGradient id="orb" cx="35%" cy="30%" r="75%">
            <Stop offset="0" stopColor={palette.lavender} />
            <Stop offset="0.55" stopColor={palette.primary} />
            <Stop offset="1" stopColor={palette.primaryHover} />
          </RadialGradient>
        </Defs>
        <Rect x={0} y={0} width={size} height={size} rx={size / 2} fill="url(#orb)" />
      </Svg>
      <Animated.View style={spark}>
        <Svg width={size * 0.46} height={size * 0.46} viewBox="0 0 24 24">
          <Path
            d="M12 1.5c.6 4.9 2.6 8.9 10.5 10.5C14.6 13.6 12.6 17.6 12 22.5 11.4 17.6 9.4 13.6 1.5 12 9.4 10.4 11.4 6.4 12 1.5z"
            fill="#FFFFFF"
          />
          <Path d="M19.5 2.5c.2 1.4.8 2 2.2 2.2-1.4.2-2 .8-2.2 2.2-.2-1.4-.8-2-2.2-2.2 1.4-.2 2-.8 2.2-2.2z" fill="#FFFFFF" opacity={0.85} />
        </Svg>
      </Animated.View>
    </View>
  );
}
