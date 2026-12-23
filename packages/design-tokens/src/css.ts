/**
 * CSS generator: emits CSS custom properties for light and dark themes plus a Tailwind v4
 * `@theme` mapping. The output is committed as `tokens.css` (run `pnpm --filter
 * @syllo/design-tokens generate`); a test fails when the committed file is stale.
 *
 * Theme selection:
 *  - default / `.light` / `[data-theme="light"]` → light
 *  - `.dark` / `[data-theme="dark"]`             → dark
 *  - `[data-theme="system"]` follows `prefers-color-scheme` without JavaScript
 */
import { themes, type ThemeColors, type ThemeName } from "./colors";
import { cssEasing, durations, easings, type EasingKey } from "./motion";
import { PRIORITY_LEVEL_KEYS, priorityColors } from "./priority";
import { radii } from "./radii";
import { SHADOW_KEYS, shadows } from "./shadows";
import { SUBJECT_COLOR_KEYS, subjectColors } from "./subjects";
import { fontFamilies, pxToRem, TYPE_SCALE_KEYS, typeScale } from "./typography";

export const CSS_VAR_PREFIX = "--syllo-";

export const kebab = (value: string) => value.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();

/** CSS variable name for a theme colour role, e.g. `primaryText` → `--syllo-primary-text`. */
export const cssVar = (role: keyof ThemeColors) => `${CSS_VAR_PREFIX}${kebab(role)}`;

/** Flat map of every theme-dependent custom property for a theme. */
export function themeCssVariables(theme: ThemeName): Record<string, string> {
  const vars: Record<string, string> = {};
  const colors = themes[theme];
  for (const role of Object.keys(colors) as (keyof ThemeColors)[]) vars[cssVar(role)] = colors[role];
  for (const key of SHADOW_KEYS) vars[`${CSS_VAR_PREFIX}shadow-${key}`] = shadows[theme][key];
  for (const key of SUBJECT_COLOR_KEYS) {
    const v = subjectColors[key][theme];
    vars[`${CSS_VAR_PREFIX}subject-${key}`] = v.solid;
    vars[`${CSS_VAR_PREFIX}subject-${key}-fg`] = v.onSolid;
    vars[`${CSS_VAR_PREFIX}subject-${key}-soft`] = v.soft;
    vars[`${CSS_VAR_PREFIX}subject-${key}-text`] = v.text;
    vars[`${CSS_VAR_PREFIX}subject-${key}-border`] = v.border;
  }
  for (const level of PRIORITY_LEVEL_KEYS) {
    const v = priorityColors[theme][level];
    vars[`${CSS_VAR_PREFIX}priority-${level}`] = v.solid;
    vars[`${CSS_VAR_PREFIX}priority-${level}-fg`] = v.onSolid;
    vars[`${CSS_VAR_PREFIX}priority-${level}-soft`] = v.soft;
    vars[`${CSS_VAR_PREFIX}priority-${level}-text`] = v.text;
  }
  return vars;
}

/**
 * Runtime aliases (`--color-*`, `--shadow-*` → `--syllo-*`). Tailwind v4 only emits theme
 * variables it finds literally in scanned sources, so names built at runtime
 * (`var(--color-subject-${key})`) would otherwise be undefined. Declared in every theme block so
 * they also resolve correctly when `.dark` is applied to a subtree.
 */
export function runtimeAliasVariables(): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const [name, value] of Object.entries(tailwindColorMap())) vars[`--color-${name}`] = value;
  for (const key of SHADOW_KEYS) vars[`--shadow-${key}`] = `var(${CSS_VAR_PREFIX}shadow-${key})`;
  return vars;
}

/** Theme-independent custom properties. */
export function staticCssVariables(): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const [key, ms] of Object.entries(durations)) vars[`${CSS_VAR_PREFIX}duration-${key}`] = `${ms}ms`;
  for (const key of Object.keys(easings) as EasingKey[]) vars[`${CSS_VAR_PREFIX}ease-${kebab(key)}`] = cssEasing(key);
  return vars;
}

/** Tailwind colour name → theme CSS variable. Includes shadcn-compatible aliases. */
export function tailwindColorMap(): Record<string, string> {
  const v = (role: keyof ThemeColors) => `var(${cssVar(role)})`;
  const map: Record<string, string> = {
    background: v("background"),
    "background-secondary": v("backgroundSecondary"),
    card: v("card"),
    "card-foreground": v("foreground"),
    elevated: v("elevated"),
    popover: v("popover"),
    "popover-foreground": v("foreground"),
    hover: v("hover"),
    overlay: v("overlay"),
    border: v("border"),
    "border-strong": v("borderStrong"),
    input: v("input"),
    ring: v("ring"),
    foreground: v("foreground"),
    "foreground-secondary": v("foregroundSecondary"),
    "foreground-muted": v("foregroundMuted"),
    "foreground-disabled": v("foregroundDisabled"),
    // shadcn aliases
    muted: v("backgroundSecondary"),
    "muted-foreground": v("foregroundSecondary"),
    accent: v("hover"),
    "accent-foreground": v("foreground"),
    destructive: v("urgentSolid"),
    "destructive-foreground": v("urgentForeground"),
  };
  for (const tone of ["primary", "secondary", "ai", "success", "warning"] as const) {
    map[tone] = v(tone);
    map[`${tone}-foreground`] = v(`${tone}Foreground`);
    map[`${tone}-soft`] = v(`${tone}Soft`);
    map[`${tone}-text`] = v(`${tone}Text`);
  }
  map["primary-hover"] = v("primaryHover");
  map.urgent = v("urgent");
  map["urgent-solid"] = v("urgentSolid");
  map["urgent-foreground"] = v("urgentForeground");
  map["urgent-soft"] = v("urgentSoft");
  map["urgent-text"] = v("urgentText");
  for (const key of SUBJECT_COLOR_KEYS) {
    for (const suffix of ["", "-fg", "-soft", "-text", "-border"]) {
      map[`subject-${key}${suffix}`] = `var(${CSS_VAR_PREFIX}subject-${key}${suffix})`;
    }
  }
  for (const level of PRIORITY_LEVEL_KEYS) {
    for (const suffix of ["", "-fg", "-soft", "-text"]) {
      map[`priority-${level}${suffix}`] = `var(${CSS_VAR_PREFIX}priority-${level}${suffix})`;
    }
  }
  return map;
}

const block = (selector: string, vars: Record<string, string>, extra: string[] = [], indent = "") => {
  const lines = [
    `${indent}${selector} {`,
    ...extra.map((l) => `${indent}  ${l}`),
    ...Object.entries(vars).map(([k, val]) => `${indent}  ${k}: ${val};`),
    `${indent}}`,
  ];
  return lines.join("\n");
};

export function generateTokensCss(): string {
  const header = `/*
 * Syllo design tokens — GENERATED FILE, DO NOT EDIT.
 * Source: packages/design-tokens/src. Regenerate: pnpm --filter @syllo/design-tokens generate
 *
 * Usage (Tailwind v4):
 *   @import "tailwindcss";
 *   @import "@syllo/design-tokens/tokens.css";
 */`;

  const lightSelector = ':root,\n.light,\n[data-theme="light"]';
  const darkSelector = '.dark,\n[data-theme="dark"]';

  const aliases = runtimeAliasVariables();
  const root = block(lightSelector, { ...staticCssVariables(), ...themeCssVariables("light"), ...aliases }, ["color-scheme: light;"]);
  const dark = block(darkSelector, { ...themeCssVariables("dark"), ...aliases }, ["color-scheme: dark;"]);
  const system = [
    "@media (prefers-color-scheme: dark) {",
    block('[data-theme="system"]', { ...themeCssVariables("dark"), ...aliases }, ["color-scheme: dark;"], "  "),
    "}",
  ].join("\n");

  const variant = '@custom-variant dark (&:where(.dark, .dark *, [data-theme="dark"], [data-theme="dark"] *));';

  const colorEntries = Object.entries(tailwindColorMap()).map(([name, value]) => `  --color-${name}: ${value};`);
  const shadowEntries = SHADOW_KEYS.map((key) => `  --shadow-${key}: var(${CSS_VAR_PREFIX}shadow-${key});`);
  const themeInline = ["@theme inline {", ...colorEntries, ...shadowEntries, "}"].join("\n");

  const typeEntries = TYPE_SCALE_KEYS.flatMap((key) => {
    const s = typeScale[key];
    return [
      `  --text-${key}: ${pxToRem(s.fontSize)};`,
      `  --text-${key}--line-height: ${pxToRem(s.lineHeight)};`,
      `  --text-${key}--letter-spacing: ${s.letterSpacing}em;`,
      `  --text-${key}--font-weight: ${s.fontWeight};`,
    ];
  });
  const radiusEntries = (["xs", "sm", "md", "control", "lg", "card", "xl", "2xl"] as const).map(
    (key) => `  --radius-${key}: ${radii[key]}px;`,
  );
  const easeEntries = (Object.keys(easings) as EasingKey[])
    .filter((key) => key !== "in" && key !== "out" && key !== "inOut")
    .map((key) => `  --ease-${kebab(key)}: ${cssEasing(key)};`);
  const themeStatic = [
    "@theme {",
    `  --font-sans: ${fontFamilies.sans};`,
    `  --font-mono: ${fontFamilies.mono};`,
    ...typeEntries,
    ...radiusEntries,
    ...easeEntries,
    "}",
  ].join("\n");

  return `${[header, root, dark, system, variant, themeInline, themeStatic].join("\n\n")}\n`;
}
