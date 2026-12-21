/**
 * Syllo visual tokens for the mobile app.
 *
 * TODO(stage2): replace this file's palette/semantic values with `@syllo/design-tokens`
 * (and `tailwind.config.js` with its `/nativewind` preset). The *shape* of `SemanticColors`
 * is what the rest of the app depends on, so the swap is a one-file change.
 */

export const palette = {
  primary: "#635BFF",
  primaryHover: "#5148E5",
  lavender: "#B8A5FF",
  sky: "#58C4FF",
  mint: "#36D399",
  amber: "#F5B942",
  coral: "#FF5964",
  white: "#FFFFFF",
  black: "#000000",
} as const;

export type ColorSchemeName = "light" | "dark";

export interface SemanticColors {
  background: string;
  backgroundMuted: string;
  card: string;
  elevated: string;
  border: string;
  text: string;
  textMuted: string;
  textSubtle: string;
  primary: string;
  primaryPressed: string;
  onPrimary: string;
  accent: string;
  success: string;
  warning: string;
  danger: string;
  info: string;
  overlay: string;
  tabBar: string;
}

export const semantic: Record<ColorSchemeName, SemanticColors> = {
  dark: {
    background: "#0B1020",
    backgroundMuted: "#101629",
    card: "#151C31",
    elevated: "#1B243B",
    border: "#27324B",
    text: "#F5F7FF",
    textMuted: "#A0ABC3",
    textSubtle: "#78859F",
    primary: palette.primary,
    primaryPressed: palette.primaryHover,
    onPrimary: palette.white,
    accent: palette.lavender,
    success: palette.mint,
    warning: palette.amber,
    danger: palette.coral,
    info: palette.sky,
    overlay: "rgba(3, 6, 15, 0.6)",
    tabBar: "rgba(21, 28, 49, 0.72)",
  },
  light: {
    background: "#F7F8FC",
    backgroundMuted: "#F0F2F8",
    card: "#FFFFFF",
    elevated: "#FFFFFF",
    border: "#E5E8F0",
    text: "#111827",
    textMuted: "#64748B",
    textSubtle: "#8792A6",
    primary: palette.primary,
    primaryPressed: palette.primaryHover,
    onPrimary: palette.white,
    accent: "#7C6BF2",
    success: "#1FA971",
    warning: "#C98A0B",
    danger: "#E5484D",
    info: "#1E9BD7",
    overlay: "rgba(17, 24, 39, 0.35)",
    tabBar: "rgba(255, 255, 255, 0.78)",
  },
};

export const radii = { xs: 8, sm: 10, md: 14, lg: 18, xl: 24, pill: 999 } as const;
export const spacing = { 0: 0, 1: 4, 2: 8, 3: 12, 4: 16, 5: 20, 6: 24, 8: 32, 10: 40, 12: 48 } as const;

export const fontFamily = {
  regular: "Inter_400Regular",
  medium: "Inter_500Medium",
  semibold: "Inter_600SemiBold",
  bold: "Inter_700Bold",
} as const;

/** Typography scale (size / line height in dp). */
export const typeScale = {
  display: { fontSize: 34, lineHeight: 40, fontFamily: fontFamily.bold, letterSpacing: -0.6 },
  title1: { fontSize: 28, lineHeight: 34, fontFamily: fontFamily.bold, letterSpacing: -0.4 },
  title2: { fontSize: 22, lineHeight: 28, fontFamily: fontFamily.semibold, letterSpacing: -0.2 },
  title3: { fontSize: 18, lineHeight: 24, fontFamily: fontFamily.semibold, letterSpacing: -0.1 },
  body: { fontSize: 16, lineHeight: 22, fontFamily: fontFamily.regular, letterSpacing: 0 },
  bodyStrong: { fontSize: 16, lineHeight: 22, fontFamily: fontFamily.semibold, letterSpacing: 0 },
  callout: { fontSize: 15, lineHeight: 20, fontFamily: fontFamily.medium, letterSpacing: 0 },
  footnote: { fontSize: 13, lineHeight: 18, fontFamily: fontFamily.regular, letterSpacing: 0 },
  caption: { fontSize: 12, lineHeight: 16, fontFamily: fontFamily.medium, letterSpacing: 0.2 },
  overline: { fontSize: 11, lineHeight: 14, fontFamily: fontFamily.semibold, letterSpacing: 0.8 },
} as const;
export type TypeVariant = keyof typeof typeScale;

export const motion = {
  fast: 140,
  base: 220,
  slow: 360,
  spring: { damping: 18, stiffness: 220, mass: 0.9 },
} as const;

/** Subject colour choices (users pick one per subject). */
export const subjectColors = [
  "#635BFF",
  "#B8A5FF",
  "#58C4FF",
  "#36D399",
  "#F5B942",
  "#FF5964",
  "#FF8A4C",
  "#2DD4BF",
  "#F472B6",
  "#94A3B8",
] as const;

/** "99 91 255" channel string for `rgb(var(--x) / <alpha-value>)` Tailwind colours. */
export function hexToChannels(hex: string): string {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const n = Number.parseInt(full.slice(0, 6), 16);
  return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`;
}

/** CSS variables consumed by tailwind.config.js, applied with NativeWind `vars()`. */
export function cssVariables(scheme: ColorSchemeName): Record<`--${string}`, string> {
  const c = semantic[scheme];
  return {
    "--color-bg": hexToChannels(c.background),
    "--color-bg-muted": hexToChannels(c.backgroundMuted),
    "--color-card": hexToChannels(c.card),
    "--color-elevated": hexToChannels(c.elevated),
    "--color-border": hexToChannels(c.border),
    "--color-text": hexToChannels(c.text),
    "--color-text-muted": hexToChannels(c.textMuted),
    "--color-text-subtle": hexToChannels(c.textSubtle),
    "--color-primary": hexToChannels(c.primary),
    "--color-primary-pressed": hexToChannels(c.primaryPressed),
    "--color-accent": hexToChannels(c.accent),
    "--color-success": hexToChannels(c.success),
    "--color-warning": hexToChannels(c.warning),
    "--color-danger": hexToChannels(c.danger),
    "--color-info": hexToChannels(c.info),
  };
}
