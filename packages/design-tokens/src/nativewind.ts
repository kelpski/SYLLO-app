/**
 * Mobile (React Native) token adapters.
 *
 * 1. `nativewindPreset` — a Tailwind v3-style preset (NativeWind 4 uses Tailwind 3 config).
 *    Semantic colours reference CSS variables holding "R G B" channels so the same class
 *    names (`bg-card`, `text-foreground-secondary`) switch with the colour scheme:
 *
 *      // tailwind.config.js
 *      presets: [require("nativewind/preset"), nativewindPreset]
 *
 *      // root layout
 *      import { vars } from "nativewind";
 *      const themeVars = { light: vars(nativeCssVariables.light), dark: vars(nativeCssVariables.dark) };
 *      <View style={[{ flex: 1 }, themeVars[colorScheme]]}>…</View>
 *
 * 2. `nativeThemes` — plain objects for `StyleSheet` usage (`nativeThemes.dark.card`).
 */
import { hexToRgbChannels } from "./contrast";
import { palette, themes, type ThemeColors, type ThemeName } from "./colors";
import { kebab, tailwindColorMap, themeCssVariables } from "./css";
import { PRIORITY_LEVEL_KEYS, priorityColors } from "./priority";
import { radii } from "./radii";
import { nativeShadows } from "./shadows";
import { spacing } from "./spacing";
import { SUBJECT_COLOR_KEYS, subjectColors } from "./subjects";
import { fontWeights, TYPE_SCALE_KEYS, typeScale } from "./typography";

const NATIVE_VAR_PREFIX = "--syllo-";

/** Colour roles whose values are opaque hex (overlay/selection use rgba and are excluded). */
const CHANNEL_ROLES = (Object.keys(themes.light) as (keyof ThemeColors)[]).filter((role) =>
  themes.light[role].startsWith("#"),
);

/**
 * `{ "--syllo-card": "255 255 255", "--color-card": "255 255 255", … }` per theme, for NativeWind's
 * `vars()`. Includes the same `--color-*` names as web `tokens.css` (as concrete channels, since
 * native variables cannot reference each other), so runtime names like
 * `--color-subject-${key}` resolve on mobile too.
 */
export const nativeCssVariables: Record<ThemeName, Record<string, string>> = {
  light: buildChannelVars("light"),
  dark: buildChannelVars("dark"),
};

function buildChannelVars(theme: ThemeName): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const role of CHANNEL_ROLES) vars[`${NATIVE_VAR_PREFIX}${kebab(role)}`] = hexToRgbChannels(themes[theme][role]);
  for (const key of SUBJECT_COLOR_KEYS) {
    const v = subjectColors[key][theme];
    vars[`${NATIVE_VAR_PREFIX}subject-${key}`] = hexToRgbChannels(v.solid);
    vars[`${NATIVE_VAR_PREFIX}subject-${key}-fg`] = hexToRgbChannels(v.onSolid);
    vars[`${NATIVE_VAR_PREFIX}subject-${key}-soft`] = hexToRgbChannels(v.soft);
    vars[`${NATIVE_VAR_PREFIX}subject-${key}-text`] = hexToRgbChannels(v.text);
  }
  for (const level of PRIORITY_LEVEL_KEYS) {
    const v = priorityColors[theme][level];
    vars[`${NATIVE_VAR_PREFIX}priority-${level}`] = hexToRgbChannels(v.solid);
    vars[`${NATIVE_VAR_PREFIX}priority-${level}-fg`] = hexToRgbChannels(v.onSolid);
    vars[`${NATIVE_VAR_PREFIX}priority-${level}-soft`] = hexToRgbChannels(v.soft);
    vars[`${NATIVE_VAR_PREFIX}priority-${level}-text`] = hexToRgbChannels(v.text);
  }
  const themeValues = themeCssVariables(theme);
  for (const [name, ref] of Object.entries(tailwindColorMap())) {
    const source = /var\((--[a-z0-9-]+)\)/.exec(ref)?.[1];
    const value = source ? themeValues[source] : undefined;
    if (value?.startsWith("#")) vars[`--color-${name}`] = hexToRgbChannels(value);
  }
  return vars;
}

const channel = (name: string) => `rgb(var(${NATIVE_VAR_PREFIX}${name}) / <alpha-value>)`;

function buildPresetColors() {
  const colors: Record<string, string | Record<string, string>> = {};
  for (const role of CHANNEL_ROLES) colors[kebab(role)] = channel(kebab(role));
  // Short aliases matching the web class names.
  colors["card-foreground"] = channel("foreground");
  colors.muted = channel("background-secondary");
  colors["muted-foreground"] = channel("foreground-secondary");
  colors.destructive = channel("urgent-solid");
  colors["destructive-foreground"] = channel("urgent-foreground");
  colors.subject = Object.fromEntries(
    SUBJECT_COLOR_KEYS.flatMap((key) => [
      [key, channel(`subject-${key}`)],
      [`${key}-fg`, channel(`subject-${key}-fg`)],
      [`${key}-soft`, channel(`subject-${key}-soft`)],
      [`${key}-text`, channel(`subject-${key}-text`)],
    ]),
  );
  colors.priority = Object.fromEntries(
    PRIORITY_LEVEL_KEYS.flatMap((level) => [
      [level, channel(`priority-${level}`)],
      [`${level}-fg`, channel(`priority-${level}-fg`)],
      [`${level}-soft`, channel(`priority-${level}-soft`)],
      [`${level}-text`, channel(`priority-${level}-text`)],
    ]),
  );
  // Static brand colours (theme-independent).
  colors.brand = {
    indigo: palette.indigo,
    "indigo-deep": palette.indigoDeep,
    lavender: palette.lavender,
    sky: palette.sky,
    mint: palette.mint,
    amber: palette.amber,
    coral: palette.coral,
  };
  return colors;
}

const px = (n: number) => `${n}px`;

export const nativewindPreset = {
  darkMode: "class" as const,
  theme: {
    extend: {
      colors: buildPresetColors(),
      borderRadius: Object.fromEntries(Object.entries(radii).map(([k, v]) => [k, px(v)])),
      spacing: Object.fromEntries(Object.entries(spacing).map(([k, v]) => [String(k), px(v)])),
      fontSize: Object.fromEntries(
        TYPE_SCALE_KEYS.map((key) => {
          const s = typeScale[key];
          return [
            key,
            [px(s.fontSize), { lineHeight: px(s.lineHeight), letterSpacing: `${s.letterSpacing}em`, fontWeight: String(s.fontWeight) }],
          ];
        }),
      ) as Record<string, [string, { lineHeight: string; letterSpacing: string; fontWeight: string }]>,
      fontWeight: Object.fromEntries(Object.entries(fontWeights).map(([k, v]) => [k, String(v)])),
    },
  },
};

export interface NativeTheme extends ThemeColors {
  name: ThemeName;
  shadows: (typeof nativeShadows)[ThemeName];
}

/** Plain theme objects for React Native `StyleSheet` usage. */
export const nativeThemes: Record<ThemeName, NativeTheme> = {
  light: { name: "light", ...themes.light, shadows: nativeShadows.light },
  dark: { name: "dark", ...themes.dark, shadows: nativeShadows.dark },
};

/** Typography styles for RN `Text` (px numbers; letterSpacing converted from em → px). */
export const nativeTypography = Object.fromEntries(
  TYPE_SCALE_KEYS.map((key) => {
    const s = typeScale[key];
    return [
      key,
      {
        fontSize: s.fontSize,
        lineHeight: s.lineHeight,
        letterSpacing: +(s.letterSpacing * s.fontSize).toFixed(2),
        fontWeight: String(s.fontWeight) as "400" | "500" | "600" | "700",
        ...(s.textTransform ? { textTransform: s.textTransform } : {}),
      },
    ];
  }),
) as Record<
  (typeof TYPE_SCALE_KEYS)[number],
  { fontSize: number; lineHeight: number; letterSpacing: number; fontWeight: "400" | "500" | "600" | "700"; textTransform?: "uppercase" }
>;
