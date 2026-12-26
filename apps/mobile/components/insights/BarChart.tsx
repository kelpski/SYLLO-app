/** Minimal accessible bar chart (react-native-svg). Values labelled; colour is not the only cue. */
import { View } from "react-native";
import Svg, { Rect } from "react-native-svg";

import { Text } from "@/components/ui";
import { useTheme } from "@/lib/theme/ThemeProvider";
import { withContentKeys } from "@syllo/utils";

export function BarChart({ data, height = 120, width, color, label }: { data: { label: string; value: number }[]; height?: number; width: number; color?: string; label: string }) {
  const { colors } = useTheme();
  const max = Math.max(1, ...data.map((d) => d.value));
  const gap = 4;
  const bw = Math.max(4, (width - gap * (data.length - 1)) / data.length);
  const summary = data.map((d) => `${d.label}: ${d.value}`).join(", ");
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={`${label}. ${summary}`}>
      <Svg width={width} height={height}>
        {withContentKeys(data, (d) => d.label).map(({ key, item: d }, i) => {
          const h = Math.max(d.value > 0 ? 3 : 1, (d.value / max) * (height - 4));
          return <Rect key={key} x={i * (bw + gap)} y={height - h} width={bw} height={h} rx={3} fill={d.value > 0 ? color ?? colors.primary : colors.border} />;
        })}
      </Svg>
      <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 4 }}>
        <Text variant="caption" tone="subtle">{data[0]?.label}</Text>
        <Text variant="caption" tone="subtle">{data.at(-1)?.label}</Text>
      </View>
    </View>
  );
}
