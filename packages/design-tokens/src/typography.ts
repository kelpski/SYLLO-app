/** Typography scale. Sizes/line-heights in px (native) — the CSS generator converts to rem. */

export const fontFamilies = {
  /** Web: Inter is loaded via next/font and exposed as `--font-inter`. */
  sans: 'var(--font-inter, "Inter"), ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  mono: 'var(--font-mono, ui-monospace), SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace',
  /** Native: undefined fontFamily → San Francisco on iOS, Roboto on Android. */
  nativeSans: undefined as string | undefined,
  nativeMono: "Menlo",
} as const;

export const fontWeights = {
  regular: 400,
  medium: 500,
  semibold: 600,
  bold: 700,
} as const;

export interface TypeStyle {
  fontSize: number;
  lineHeight: number;
  /** em */
  letterSpacing: number;
  fontWeight: (typeof fontWeights)[keyof typeof fontWeights];
  textTransform?: "uppercase";
}

export const TYPE_SCALE_KEYS = [
  "display",
  "h1",
  "h2",
  "h3",
  "h4",
  "body-lg",
  "body",
  "small",
  "caption",
  "label",
  "overline",
] as const;
export type TypeScaleKey = (typeof TYPE_SCALE_KEYS)[number];

export const typeScale: Record<TypeScaleKey, TypeStyle> = {
  display: { fontSize: 44, lineHeight: 48, letterSpacing: -0.03, fontWeight: 700 },
  h1: { fontSize: 32, lineHeight: 38, letterSpacing: -0.025, fontWeight: 700 },
  h2: { fontSize: 24, lineHeight: 30, letterSpacing: -0.02, fontWeight: 600 },
  h3: { fontSize: 20, lineHeight: 26, letterSpacing: -0.015, fontWeight: 600 },
  h4: { fontSize: 17, lineHeight: 24, letterSpacing: -0.01, fontWeight: 600 },
  "body-lg": { fontSize: 17, lineHeight: 26, letterSpacing: -0.005, fontWeight: 400 },
  body: { fontSize: 15, lineHeight: 22, letterSpacing: -0.003, fontWeight: 400 },
  small: { fontSize: 13, lineHeight: 18, letterSpacing: 0, fontWeight: 400 },
  caption: { fontSize: 12, lineHeight: 16, letterSpacing: 0.005, fontWeight: 400 },
  label: { fontSize: 13, lineHeight: 16, letterSpacing: 0, fontWeight: 500 },
  overline: { fontSize: 11, lineHeight: 14, letterSpacing: 0.08, fontWeight: 600, textTransform: "uppercase" },
};

/** Use for times, durations, counters and statistics so digits don't jitter. */
export const tabularNumbers = { fontVariantNumeric: "tabular-nums" } as const;
/** React Native equivalent. */
export const nativeTabularNumbers = { fontVariant: ["tabular-nums"] as ["tabular-nums"] };

export const pxToRem = (px: number, base = 16) => `${+(px / base).toFixed(4)}rem`;
