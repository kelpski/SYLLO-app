import { View } from "react-native";

import { Text } from "@/components/ui";
import { parseMarkdown, type Block, type Inline } from "@/lib/ai/markdown";
import { useTheme } from "@/lib/theme/ThemeProvider";
import { fontFamily, radii } from "@/theme/tokens";
import { withContentKeys } from "@syllo/utils";

const blockText = (b: Block): string => `${b.kind}:${b.kind === "code" ? b.text : b.inline.map((p) => p.text).join("")}`;

function InlineText({ parts }: { parts: Inline[] }) {
  const { colors } = useTheme();
  return (
    <>
      {withContentKeys(parts, (p) => `${p.bold ? "b" : ""}${p.italic ? "i" : ""}${p.code ? "c" : ""}:${p.text}`).map(({ key, item: p }) => (
        <Text
          key={key}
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
      {withContentKeys(parseMarkdown(text), blockText).map(({ key, item: b }) => {
        if (b.kind === "heading") return <Text key={key} variant={b.level === 1 ? "h3" : "h4"}><InlineText parts={b.inline} /></Text>;
        if (b.kind === "code")
          return (
            <View key={key} style={{ padding: 10, borderRadius: radii.sm, backgroundColor: colors.backgroundMuted }}>
              <Text variant="footnote" selectable style={{ fontFamily: "Menlo" }}>{b.text}</Text>
            </View>
          );
        if (b.kind === "bullet")
          return (
            <View key={key} style={{ flexDirection: "row", gap: 6 }}>
              <Text variant="body" tone="muted" tabular>{b.ordinal ? `${b.ordinal}.` : "•"}</Text>
              <Text variant="body" style={{ flex: 1 }}><InlineText parts={b.inline} /></Text>
            </View>
          );
        return <Text key={key} variant="body" selectable><InlineText parts={b.inline} /></Text>;
      })}
    </View>
  );
}
