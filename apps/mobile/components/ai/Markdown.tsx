import { View } from "react-native";

import { Text } from "@/components/ui";
import { parseMarkdown, type Inline } from "@/lib/ai/markdown";
import { useTheme } from "@/lib/theme/ThemeProvider";
import { fontFamily, radii } from "@/theme/tokens";

function InlineText({ parts }: { parts: Inline[] }) {
  const { colors } = useTheme();
  return (
    <>
      {parts.map((p, i) => (
        <Text
          key={i}
          variant="body"
          style={[
            p.bold ? { fontFamily: fontFamily.semibold } : null,
            p.italic ? { fontStyle: "italic" } : null,
            p.code ? { fontFamily: "Menlo", backgroundColor: colors.backgroundMuted } : null,
          ]}
        >
          {p.text}
        </Text>
      ))}
    </>
  );
}

export function Markdown({ text }: { text: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: 6 }}>
      {parseMarkdown(text).map((b, i) => {
        if (b.kind === "heading") return <Text key={i} variant={b.level === 1 ? "h3" : "h4"}><InlineText parts={b.inline} /></Text>;
        if (b.kind === "code")
          return (
            <View key={i} style={{ padding: 10, borderRadius: radii.sm, backgroundColor: colors.backgroundMuted }}>
              <Text variant="footnote" selectable style={{ fontFamily: "Menlo" }}>{b.text}</Text>
            </View>
          );
        if (b.kind === "bullet")
          return (
            <View key={i} style={{ flexDirection: "row", gap: 6 }}>
              <Text variant="body" tone="muted" tabular>{b.ordinal ? `${b.ordinal}.` : "•"}</Text>
              <Text variant="body" style={{ flex: 1 }}><InlineText parts={b.inline} /></Text>
            </View>
          );
        return <Text key={i} variant="body" selectable><InlineText parts={b.inline} /></Text>;
      })}
    </View>
  );
}
