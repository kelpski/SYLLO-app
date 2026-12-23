import { Pressable, ScrollView, View } from "react-native";

import { Text } from "@/components/ui";
import { haptics } from "@/lib/haptics";
import { useTheme } from "@/lib/theme/ThemeProvider";
import { radii } from "@/theme/tokens";

export interface ChipOption<T extends string | number | null> {
  value: T;
  label: string;
  color?: string;
}

/** Single-select chip row (horizontally scrollable). */
export function ChipRow<T extends string | number | null>({
  options,
  value,
  onChange,
  wrap,
  accessibilityLabel,
}: {
  options: readonly ChipOption<T>[];
  value: T;
  onChange: (v: T) => void;
  wrap?: boolean;
  accessibilityLabel?: string;
}) {
  const { colors } = useTheme();
  const chips = options.map((o) => {
    const selected = o.value === value;
    return (
      <Pressable
        key={String(o.value)}
        accessibilityRole="radio"
        accessibilityState={{ selected }}
        onPress={() => {
          haptics.select();
          onChange(o.value);
        }}
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
          paddingHorizontal: 12,
          paddingVertical: 8,
          borderRadius: radii.pill,
          borderWidth: 1,
          borderColor: selected ? colors.primary : colors.border,
          backgroundColor: selected ? colors.primarySoft : colors.card,
        }}
      >
        {o.color ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: o.color }} /> : null}
        <Text variant="callout" style={{ color: selected ? colors.primaryText : colors.text }}>{o.label}</Text>
      </Pressable>
    );
  });
  if (wrap) return <View accessibilityRole="radiogroup" accessibilityLabel={accessibilityLabel} style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{chips}</View>;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityRole="radiogroup" accessibilityLabel={accessibilityLabel} contentContainerStyle={{ gap: 8 }} keyboardShouldPersistTaps="handled">
      {chips}
    </ScrollView>
  );
}

/** Multi-select chips. */
export function MultiChips<T extends string | number>({ options, values, onChange }: { options: readonly ChipOption<T>[]; values: readonly T[]; onChange: (v: T[]) => void }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      {options.map((o) => {
        const selected = values.includes(o.value);
        return (
          <Pressable
            key={String(o.value)}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: selected }}
            onPress={() => {
              haptics.select();
              onChange(selected ? values.filter((v) => v !== o.value) : [...values, o.value]);
            }}
            style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: radii.pill, borderWidth: 1, borderColor: selected ? colors.primary : colors.border, backgroundColor: selected ? colors.primarySoft : colors.card }}
          >
            {o.color ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: o.color }} /> : null}
            <Text variant="callout" style={{ color: selected ? colors.primaryText : colors.text }}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
