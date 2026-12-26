import type { ReactNode } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle, Rect } from "react-native-svg";

import { Text } from "@/components/ui";
import { useTheme } from "@/lib/theme/ThemeProvider";
import { palette } from "@/theme/tokens";

/** Werloo mark: three "organised" rows. */
export function SylloMark({ size = 44 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48" accessibilityLabel="Werloo">
      <Rect width={48} height={48} rx={14} fill={palette.primary} />
      {[0, 1, 2].map((row) => (
        <Circle key={`dot-${row}`} cx={14} cy={15 + row * 9} r={2.6} fill="#fff" />
      ))}
      <Rect x={19} y={12.5} width={17} height={5} rx={2.5} fill="#fff" />
      <Rect x={19} y={21.5} width={13} height={5} rx={2.5} fill="#fff" />
      <Rect x={19} y={30.5} width={9} height={5} rx={2.5} fill="#fff" />
    </Svg>
  );
}

export function AuthScaffold({ title, subtitle, children, footer }: { title: string; subtitle?: string; children: ReactNode; footer?: ReactNode }) {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.background }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ flexGrow: 1, paddingTop: insets.top + 32, paddingBottom: insets.bottom + 24, paddingHorizontal: 24, gap: 24 }}
      >
        <View style={{ gap: 16 }}>
          <SylloMark />
          <View style={{ gap: 6 }}>
            <Text variant="title1">{title}</Text>
            {subtitle ? (
              <Text variant="body" tone="muted">
                {subtitle}
              </Text>
            ) : null}
          </View>
        </View>
        <View style={{ gap: 16 }}>{children}</View>
        {footer ? <View style={{ marginTop: "auto", alignItems: "center", gap: 8 }}>{footer}</View> : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

export function FormMessage({ text, tone = "danger" }: { text: string | null; tone?: "danger" | "success" | "muted" }) {
  const { colors } = useTheme();
  if (!text) return null;
  const c = tone === "danger" ? colors.danger : tone === "success" ? colors.success : colors.textMuted;
  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={{ padding: 12, borderRadius: 12, backgroundColor: `${c}1A`, borderWidth: 1, borderColor: `${c}40` }}
    >
      <Text variant="footnote" style={{ color: c }}>
        {text}
      </Text>
    </View>
  );
}
