import { useEffect, useState } from "react";
import { Pressable, View, type LayoutChangeEvent } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";

import { haptics } from "@/lib/haptics";
import { useTheme } from "@/lib/theme/ThemeProvider";
import { motion, radii } from "@/theme/tokens";

import { Text } from "./Text";

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
}

export interface SegmentedControlProps<T extends string> {
  options: readonly SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  accessibilityLabel?: string;
}

export function SegmentedControl<T extends string>({ options, value, onChange, accessibilityLabel }: SegmentedControlProps<T>) {
  const { colors, reducedMotion, isDark } = useTheme();
  const [width, setWidth] = useState(0);
  const index = Math.max(0, options.findIndex((o) => o.value === value));
  const segment = options.length > 0 ? (width - 8) / options.length : 0;
  const x = useSharedValue(0);

  useEffect(() => {
    const target = index * segment;
    x.value = reducedMotion ? target : withSpring(target, motion.spring);
  }, [index, segment, reducedMotion, x]);

  const indicator = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));

  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
      onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
      style={{ flexDirection: "row", padding: 4, borderRadius: radii.md, backgroundColor: colors.backgroundMuted, borderWidth: 1, borderColor: colors.border }}
    >
      {width > 0 ? (
        <Animated.View
          style={[
            {
              position: "absolute",
              top: 4,
              bottom: 4,
              left: 4,
              width: segment,
              borderRadius: radii.sm,
              backgroundColor: isDark ? colors.elevated : colors.card,
              shadowColor: "#000",
              shadowOpacity: isDark ? 0 : 0.08,
              shadowRadius: 6,
              shadowOffset: { width: 0, height: 2 },
              elevation: isDark ? 0 : 2,
            },
            indicator,
          ]}
        />
      ) : null}
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            onPress={() => {
              if (selected) return;
              haptics.select();
              onChange(o.value);
            }}
            style={{ flex: 1, paddingVertical: 8, alignItems: "center", justifyContent: "center" }}
          >
            <Text variant="callout" tone={selected ? "default" : "muted"} numberOfLines={1}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
