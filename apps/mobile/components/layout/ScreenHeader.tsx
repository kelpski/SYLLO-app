import type { ReactNode } from "react";
import { View } from "react-native";

import { Text } from "@/components/ui";

export function ScreenHeader({ eyebrow, title, right }: { eyebrow?: string; title: string; right?: ReactNode }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 12, marginBottom: 4 }}>
      <View style={{ flex: 1, gap: 2 }}>
        {eyebrow ? (
          <Text variant="overline" tone="muted" style={{ textTransform: "uppercase" }}>
            {eyebrow}
          </Text>
        ) : null}
        <Text variant="title1" numberOfLines={2}>
          {title}
        </Text>
      </View>
      {right}
    </View>
  );
}
