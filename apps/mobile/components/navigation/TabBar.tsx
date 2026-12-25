/**
 * Floating, frosted-glass tab bar with the Werloo AI button in the centre.
 */
import type { BottomTabBarProps } from "expo-router/tabs";
import { BlurView } from "expo-blur";
import { CalendarDays, ChartColumn, House, ListChecks, type LucideIcon } from "lucide-react-native";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Text } from "@/components/ui";
import { haptics } from "@/lib/haptics";
import { useTheme } from "@/lib/theme/ThemeProvider";
import { radii } from "@/theme/tokens";

import { AssistantGlyph } from "./AssistantGlyph";

export const TAB_BAR_HEIGHT = 68;

const ICONS: Record<string, LucideIcon> = {
  index: House,
  calendar: CalendarDays,
  tasks: ListChecks,
  insights: ChartColumn,
};

export function TabBar({ state, descriptors, emitter, navigateToTab }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const { colors, isDark, reducedMotion } = useTheme();

  return (
    <View
      pointerEvents="box-none"
      style={{ position: "absolute", left: 16, right: 16, bottom: Math.max(insets.bottom, 12) }}
    >
      <View
        style={{
          height: TAB_BAR_HEIGHT,
          borderRadius: radii.xl,
          overflow: Platform.OS === "android" ? "hidden" : "visible",
          shadowColor: "#000",
          shadowOpacity: isDark ? 0.45 : 0.12,
          shadowRadius: 24,
          shadowOffset: { width: 0, height: 10 },
          elevation: 12,
        }}
      >
        <View style={[StyleSheet.absoluteFill, { borderRadius: radii.xl, overflow: "hidden" }]}>
          <BlurView
            intensity={Platform.OS === "ios" ? 60 : 40}
            tint={isDark ? "dark" : "light"}
            style={StyleSheet.absoluteFill}
          />
          <View
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: colors.tabBar, borderRadius: radii.xl, borderWidth: 1, borderColor: colors.border },
            ]}
          />
        </View>
        <View accessibilityRole="tablist" style={{ flex: 1, flexDirection: "row", alignItems: "center", paddingHorizontal: 6 }}>
          {state.routes.map((route, index) => {
            const focused = index === state.index;
            const options = descriptors[route.key]?.options ?? {};
            const label = options.title ?? route.name;
            const onPress = () => {
              const event = emitter.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
              if (!focused && !event.defaultPrevented) {
                haptics.select();
                navigateToTab(route.key);
              }
            };
            const onLongPress = () => emitter.emit({ type: "tabLongPress", target: route.key });
            const a11y = options.tabBarAccessibilityLabel ?? `${label}, ${index + 1} / ${state.routes.length}`;

            if (route.name === "assistant") {
              return (
                <Pressable
                  key={route.key}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: focused }}
                  accessibilityLabel={a11y}
                  onPress={onPress}
                  onLongPress={onLongPress}
                  hitSlop={6}
                  style={{ flex: 1, alignItems: "center", marginTop: -26 }}
                >
                  <AssistantGlyph focused={focused} reducedMotion={reducedMotion} />
                </Pressable>
              );
            }

            const Icon = ICONS[route.name] ?? House;
            const tint = focused ? colors.primary : colors.textMuted;
            return (
              <Pressable
                key={route.key}
                accessibilityRole="tab"
                accessibilityState={{ selected: focused }}
                accessibilityLabel={a11y}
                onPress={onPress}
                onLongPress={onLongPress}
                style={({ pressed }) => ({ flex: 1, alignItems: "center", justifyContent: "center", gap: 3, opacity: pressed ? 0.6 : 1 })}
              >
                <Icon size={22} color={tint} strokeWidth={focused ? 2.3 : 1.9} />
                <Text variant="caption" numberOfLines={1} style={{ color: tint, fontSize: 11 }}>
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}
