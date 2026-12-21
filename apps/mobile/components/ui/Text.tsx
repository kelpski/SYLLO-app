import type { ComponentRef, Ref } from "react";
import { Text as RNText, type TextProps as RNTextProps, type TextStyle } from "react-native";

import { useTheme } from "@/lib/theme/ThemeProvider";
import { typeScale, type SemanticColors, type TypeVariant } from "@/theme/tokens";

export type TextTone = "default" | "muted" | "subtle" | "primary" | "accent" | "danger" | "success" | "warning" | "onPrimary";

export interface TextProps extends RNTextProps {
  variant?: TypeVariant;
  tone?: TextTone;
  /** Fixed-width digits for timers, counts and dates. */
  tabular?: boolean;
  align?: TextStyle["textAlign"];
  className?: string;
  ref?: Ref<ComponentRef<typeof RNText>>;
}

const toneColor = (c: SemanticColors, tone: TextTone): string =>
  ({
    default: c.text,
    muted: c.textMuted,
    subtle: c.textSubtle,
    primary: c.primary,
    accent: c.accent,
    danger: c.danger,
    success: c.success,
    warning: c.warning,
    onPrimary: c.onPrimary,
  })[tone];

const HEADINGS: ReadonlySet<TypeVariant> = new Set(["display", "title1", "title2", "title3"]);

/** Typography primitive: Inter scale, theme-aware colour, Dynamic Type respected (capped at 1.6×). */
export function Text({ variant = "body", tone = "default", tabular, align, style, accessibilityRole, ref, ...rest }: TextProps) {
  const { colors } = useTheme();
  return (
    <RNText
      ref={ref}
      maxFontSizeMultiplier={1.6}
      accessibilityRole={accessibilityRole ?? (HEADINGS.has(variant) ? "header" : undefined)}
      style={[
        typeScale[variant],
        { color: toneColor(colors, tone) },
        tabular ? { fontVariant: ["tabular-nums"] } : null,
        align ? { textAlign: align } : null,
        style,
      ]}
      {...rest}
    />
  );
}
