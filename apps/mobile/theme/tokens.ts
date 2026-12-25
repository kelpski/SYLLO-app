/**
 * Mobile view of the shared Werloo design tokens (`@syllo/design-tokens`).
 *
 * All colour, radius, spacing and type values come from the shared package. This file only
 * adds:
 *  - `SemanticColors`: the role names RN components use (`text`, `textMuted`, `onPrimary`…),
 *    mapped 1:1 onto the shared `nativeThemes` roles;
 *  - Inter font families per weight (RN cannot pick a weight inside one font file);
 *  - a few mobile type aliases (`bodyStrong`, `callout`, `footnote`, `title1-3`).
 */
import {
  durations,
  nativeCssVariables,
  nativeShadows,
  nativeThemes,
  nativeTypography,
  palette as sharedPalette,
  priorityColors,
  radii as sharedRadii,
  spacing as sharedSpacing,
  springs,
  SUBJECT_BASE_COLORS,
  SUBJECT_COLOR_KEYS,
  subjectColors,
  subjectColorFor,
  isSubjectColorKey,
  type NativeTheme,
  type SubjectColorKey,
} from "@syllo/design-tokens";

export { nativeCssVariables, priorityColors, subjectColors, SUBJECT_BASE_COLORS, SUBJECT_COLOR_KEYS, type SubjectColorKey };

export const palette = {
  primary: sharedPalette.indigo,
  primaryHover: sharedPalette.indigoDeep,
  lavender: sharedPalette.lavender,
  sky: sharedPalette.sky,
  mint: sharedPalette.mint,
  amber: sharedPalette.amber,
  coral: sharedPalette.coral,
  white: sharedPalette.white,
  ink: sharedPalette.ink,
} as const;

export type ColorSchemeName = "light" | "dark";

export interface SemanticColors extends NativeTheme {
  text: string;
  textMuted: string;
  textSubtle: string;
  backgroundMuted: string;
  primaryPressed: string;
  onPrimary: string;
  accent: string;
  danger: string;
  info: string;
  tabBar: string;
}

function adapt(t: NativeTheme, scheme: ColorSchemeName): SemanticColors {
  return {
    ...t,
    text: t.foreground,
    textMuted: t.foregroundSecondary,
    textSubtle: t.foregroundMuted,
    backgroundMuted: t.backgroundSecondary,
    primaryPressed: t.primaryHover,
    onPrimary: t.primaryForeground,
    accent: t.secondaryText,
    danger: t.urgentSolid,
    info: t.aiText,
    tabBar: scheme === "dark" ? "rgba(21, 28, 49, 0.72)" : "rgba(255, 255, 255, 0.78)",
  };
}

export const semantic: Record<ColorSchemeName, SemanticColors> = {
  light: adapt(nativeThemes.light, "light"),
  dark: adapt(nativeThemes.dark, "dark"),
};

export const shadows = nativeShadows;
export const radii = { xs: sharedRadii.xs, sm: sharedRadii.sm, md: sharedRadii.control + 2, lg: sharedRadii.card, xl: sharedRadii["2xl"], pill: sharedRadii.full } as const;
export const spacing = sharedSpacing;

export const fontFamily = {
  regular: "Inter_400Regular",
  medium: "Inter_500Medium",
  semibold: "Inter_600SemiBold",
  bold: "Inter_700Bold",
} as const;

const FAMILY_BY_WEIGHT: Record<string, string> = {
  "400": fontFamily.regular,
  "500": fontFamily.medium,
  "600": fontFamily.semibold,
  "700": fontFamily.bold,
};

type SharedKey = keyof typeof nativeTypography;
function style(key: SharedKey, weight?: "400" | "500" | "600" | "700") {
  const s = nativeTypography[key];
  const w = weight ?? s.fontWeight;
  return {
    fontSize: s.fontSize,
    lineHeight: s.lineHeight,
    letterSpacing: s.letterSpacing,
    fontFamily: FAMILY_BY_WEIGHT[w] ?? fontFamily.regular,
    ...("textTransform" in s && s.textTransform ? { textTransform: s.textTransform as "uppercase" } : {}),
  };
}

/** Typography: the shared scale plus mobile aliases. Weight is expressed through the font family. */
export const typeScale = {
  display: style("display"),
  h1: style("h1"),
  h2: style("h2"),
  h3: style("h3"),
  h4: style("h4"),
  "body-lg": style("body-lg"),
  body: style("body"),
  small: style("small"),
  caption: style("caption"),
  label: style("label"),
  overline: style("overline"),
  // Mobile aliases
  title1: style("h1"),
  title2: style("h2"),
  title3: style("h3"),
  bodyStrong: style("body", "600"),
  callout: style("label", "500"),
  footnote: style("small"),
} as const;
export type TypeVariant = keyof typeof typeScale;

export const motion = {
  fast: durations.fast,
  base: durations.base,
  slow: durations.slow,
  celebrate: durations.celebrate,
  spring: { damping: springs.snappy.damping, stiffness: springs.snappy.stiffness, mass: springs.snappy.mass },
  gentle: { damping: springs.gentle.damping, stiffness: springs.gentle.stiffness, mass: springs.gentle.mass },
} as const;

/** Stored subject hex → nearest palette key (exact first). Mirrors the web helper. */
export function subjectKeyFromHex(hex: string | null | undefined, fallbackName = ""): SubjectColorKey {
  if (isSubjectColorKey(hex)) return hex;
  if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) return subjectColorFor(fallbackName);
  const n = Number.parseInt(hex.slice(1), 16);
  const t = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  let best: SubjectColorKey = "indigo";
  let bestDist = Infinity;
  for (const key of SUBJECT_COLOR_KEYS) {
    const c = Number.parseInt(SUBJECT_BASE_COLORS[key].slice(1), 16);
    const d = (((c >> 16) & 255) - t[0]!) ** 2 + (((c >> 8) & 255) - t[1]!) ** 2 + ((c & 255) - t[2]!) ** 2;
    if (d < bestDist) {
      bestDist = d;
      best = key;
    }
  }
  return best;
}

/** Theme-aware subject colour variant for a stored hex. */
export function subjectVariant(hex: string | null | undefined, scheme: ColorSchemeName, name = "") {
  return subjectColors[subjectKeyFromHex(hex, name)][scheme];
}

/** "#RRGGBB" + alpha 0..1 → "#RRGGBBAA". */
export function withAlpha(hex: string, alpha: number): string {
  const a = Math.round(Math.max(0, Math.min(1, alpha)) * 255).toString(16).padStart(2, "0");
  return `${hex.slice(0, 7)}${a}`;
}
