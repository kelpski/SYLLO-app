/**
 * Syllo colour system.
 *
 * - `palette` holds the raw brand values exactly as specified by the brand.
 * - `themes.light` / `themes.dark` hold semantic roles. Where a raw brand value does not meet
 *   WCAG AA for its role (e.g. mint text on a light background), an accessible variant is
 *   derived deterministically with `ensureContrast` so the guarantee lives in code and is
 *   asserted by tests (see test/contrast.test.ts).
 */
import { ensureContrast, mix, withAlpha, WCAG } from "./contrast";

export const palette = {
  indigo: "#635BFF", // Electric Indigo — primary
  indigoDeep: "#5148E5", // Deep Indigo — primary hover
  lavender: "#B8A5FF", // Soft Lavender — secondary
  sky: "#58C4FF", // Sky Blue — AI accent
  mint: "#36D399", // success
  amber: "#F5B942", // warning
  coral: "#FF5964", // urgent

  ink: "#0B1020",
  white: "#FFFFFF",

  // Dark surfaces
  night900: "#0B1020",
  night800: "#101629",
  night700: "#151C31",
  night600: "#1B243B",
  night500: "#27324B",
  night300: "#78859F",
  night200: "#A0ABC3",
  night50: "#F5F7FF",

  // Light surfaces
  mist50: "#F7F8FC",
  mist100: "#F0F2F8",
  mist200: "#E5E8F0",
  slate900: "#111827",
  slate500: "#64748B",
} as const;

export type PaletteColor = keyof typeof palette;

/** Every semantic colour role available in both themes. */
export interface ThemeColors {
  /** App canvas. */
  background: string;
  /** Secondary canvas: sidebars, grouped sections, muted fills. */
  backgroundSecondary: string;
  /** Card surface. */
  card: string;
  /** Raised surface above cards (menus, popovers, sheets in dark mode). */
  elevated: string;
  popover: string;
  /** Neutral hover / selected fill for list rows and menu items. */
  hover: string;
  /** Modal scrim. */
  overlay: string;

  border: string;
  borderStrong: string;
  input: string;
  ring: string;

  /** Primary text. */
  foreground: string;
  /** Secondary text (AA on background, backgroundSecondary, card and elevated). */
  foregroundSecondary: string;
  /** Tertiary / supporting text (AA on background and card). */
  foregroundMuted: string;
  /** Disabled text and placeholder glyphs (not required to meet AA, per WCAG 1.4.3 exception). */
  foregroundDisabled: string;

  primary: string;
  primaryHover: string;
  /** Text / icon colour on a solid primary fill ("on-primary"). */
  primaryForeground: string;
  primarySoft: string;
  /** Primary-hued text that is AA on all surfaces (links, active nav labels). */
  primaryText: string;

  secondary: string;
  secondaryForeground: string;
  secondarySoft: string;
  secondaryText: string;

  ai: string;
  aiForeground: string;
  aiSoft: string;
  aiText: string;

  success: string;
  successForeground: string;
  successSoft: string;
  successText: string;

  warning: string;
  warningForeground: string;
  warningSoft: string;
  warningText: string;

  /** Brand coral — dots, borders, indicators. */
  urgent: string;
  /** Solid fill for destructive buttons (AA with `urgentForeground`). */
  urgentSolid: string;
  urgentForeground: string;
  urgentSoft: string;
  urgentText: string;

  selection: string;
}

export type ThemeName = "light" | "dark";
export type ColorRole = keyof ThemeColors;

/* ----------------------------------------------------------------------------------------- */

const light = (() => {
  const background = palette.mist50;
  const backgroundSecondary = palette.mist100;
  const card = palette.white;
  const textSurfaces = [background, backgroundSecondary, card];
  const soft = (c: string) => mix(c, card, 0.88);

  const primarySoft = soft(palette.indigo);
  const secondarySoft = soft(palette.lavender);
  const aiSoft = soft(palette.sky);
  const successSoft = soft(palette.mint);
  const warningSoft = soft(palette.amber);
  const urgentSoft = soft(palette.coral);

  const colors: ThemeColors = {
    background,
    backgroundSecondary,
    card,
    elevated: palette.white,
    popover: palette.white,
    hover: "#EEF0F8",
    overlay: withAlpha(palette.ink, 0.4),

    border: palette.mist200,
    borderStrong: "#D3D8E4",
    input: "#DCE0EA",
    ring: palette.indigo,

    foreground: palette.slate900,
    // Brand #64748B is 4.25:1 on #F0F2F8 — darken just enough for AA on every surface.
    foregroundSecondary: ensureContrast(palette.slate500, textSurfaces),
    foregroundMuted: ensureContrast("#7B8699", [background, card]),
    foregroundDisabled: "#A3ACBC",

    primary: palette.indigo,
    primaryHover: palette.indigoDeep,
    primaryForeground: palette.white,
    primarySoft,
    primaryText: ensureContrast(palette.indigo, [...textSurfaces, primarySoft]),

    secondary: palette.lavender,
    secondaryForeground: palette.ink,
    secondarySoft,
    secondaryText: ensureContrast("#6E52F0", [...textSurfaces, secondarySoft]),

    ai: palette.sky,
    aiForeground: palette.ink,
    aiSoft,
    aiText: ensureContrast("#0A84C6", [...textSurfaces, aiSoft]),

    success: palette.mint,
    successForeground: palette.ink,
    successSoft,
    successText: ensureContrast("#1E9468", [...textSurfaces, successSoft]),

    warning: palette.amber,
    warningForeground: palette.ink,
    warningSoft,
    warningText: ensureContrast("#A86E06", [...textSurfaces, warningSoft]),

    urgent: palette.coral,
    urgentSolid: ensureContrast("#E5404F", palette.white),
    urgentForeground: palette.white,
    urgentSoft,
    urgentText: ensureContrast("#E0364A", [...textSurfaces, urgentSoft]),

    selection: withAlpha(palette.indigo, 0.18),
  };
  return colors;
})();

const dark = (() => {
  const background = palette.night900;
  const backgroundSecondary = palette.night800;
  const card = palette.night700;
  const elevated = palette.night600;
  const textSurfaces = [background, backgroundSecondary, card, elevated];
  const soft = (c: string) => mix(c, card, 0.8);

  const primarySoft = soft(palette.indigo);
  const secondarySoft = soft(palette.lavender);
  const aiSoft = soft(palette.sky);
  const successSoft = soft(palette.mint);
  const warningSoft = soft(palette.amber);
  const urgentSoft = soft(palette.coral);

  const colors: ThemeColors = {
    background,
    backgroundSecondary,
    card,
    elevated,
    popover: elevated,
    hover: "#1E2842",
    overlay: withAlpha("#03060E", 0.64),

    border: palette.night500,
    borderStrong: "#34405C",
    input: "#2C3752",
    ring: "#8F88FF",

    foreground: palette.night50,
    foregroundSecondary: palette.night200,
    // Brand #78859F is 4.15:1 on elevated (#1B243B) — lighten just enough for AA everywhere.
    foregroundMuted: ensureContrast(palette.night300, textSurfaces),
    foregroundDisabled: "#56627C",

    primary: palette.indigo,
    primaryHover: palette.indigoDeep,
    primaryForeground: palette.white,
    primarySoft,
    primaryText: ensureContrast("#8F88FF", [...textSurfaces, primarySoft]),

    secondary: palette.lavender,
    secondaryForeground: palette.ink,
    secondarySoft,
    secondaryText: ensureContrast(palette.lavender, [...textSurfaces, secondarySoft]),

    ai: palette.sky,
    aiForeground: palette.ink,
    aiSoft,
    aiText: ensureContrast(palette.sky, [...textSurfaces, aiSoft]),

    success: palette.mint,
    successForeground: palette.ink,
    successSoft,
    successText: ensureContrast(palette.mint, [...textSurfaces, successSoft]),

    warning: palette.amber,
    warningForeground: palette.ink,
    warningSoft,
    warningText: ensureContrast(palette.amber, [...textSurfaces, warningSoft]),

    urgent: palette.coral,
    urgentSolid: ensureContrast("#E5404F", palette.white),
    urgentForeground: palette.white,
    urgentSoft,
    urgentText: ensureContrast("#FF6B75", [...textSurfaces, urgentSoft]),

    selection: withAlpha(palette.indigo, 0.35),
  };
  return colors;
})();

export const themes: Record<ThemeName, ThemeColors> = { light, dark };

/** Pairs that must meet WCAG AA for normal text — asserted in tests for both themes. */
export const TEXT_CONTRAST_PAIRS: ReadonlyArray<readonly [fg: ColorRole, bg: ColorRole, min: number]> = [
  ["foreground", "background", WCAG.AA_TEXT],
  ["foreground", "backgroundSecondary", WCAG.AA_TEXT],
  ["foreground", "card", WCAG.AA_TEXT],
  ["foreground", "elevated", WCAG.AA_TEXT],
  ["foreground", "hover", WCAG.AA_TEXT],
  ["foregroundSecondary", "background", WCAG.AA_TEXT],
  ["foregroundSecondary", "backgroundSecondary", WCAG.AA_TEXT],
  ["foregroundSecondary", "card", WCAG.AA_TEXT],
  ["foregroundSecondary", "elevated", WCAG.AA_TEXT],
  ["foregroundMuted", "background", WCAG.AA_TEXT],
  ["foregroundMuted", "card", WCAG.AA_TEXT],
  ["primaryForeground", "primary", WCAG.AA_TEXT],
  ["primaryForeground", "primaryHover", WCAG.AA_TEXT],
  ["primaryText", "background", WCAG.AA_TEXT],
  ["primaryText", "card", WCAG.AA_TEXT],
  ["primaryText", "primarySoft", WCAG.AA_TEXT],
  ["secondaryForeground", "secondary", WCAG.AA_TEXT],
  ["secondaryText", "card", WCAG.AA_TEXT],
  ["secondaryText", "secondarySoft", WCAG.AA_TEXT],
  ["aiForeground", "ai", WCAG.AA_TEXT],
  ["aiText", "card", WCAG.AA_TEXT],
  ["aiText", "background", WCAG.AA_TEXT],
  ["aiText", "aiSoft", WCAG.AA_TEXT],
  ["successForeground", "success", WCAG.AA_TEXT],
  ["successText", "card", WCAG.AA_TEXT],
  ["successText", "background", WCAG.AA_TEXT],
  ["successText", "successSoft", WCAG.AA_TEXT],
  ["warningForeground", "warning", WCAG.AA_TEXT],
  ["warningText", "card", WCAG.AA_TEXT],
  ["warningText", "background", WCAG.AA_TEXT],
  ["warningText", "warningSoft", WCAG.AA_TEXT],
  ["urgentForeground", "urgentSolid", WCAG.AA_TEXT],
  ["urgentText", "card", WCAG.AA_TEXT],
  ["urgentText", "background", WCAG.AA_TEXT],
  ["urgentText", "urgentSoft", WCAG.AA_TEXT],
];

/** Non-text UI pairs (indicators, focus rings) that must meet 3:1 (WCAG 1.4.11). */
export const UI_CONTRAST_PAIRS: ReadonlyArray<readonly [fg: ColorRole, bg: ColorRole, min: number]> = [
  ["ring", "background", WCAG.AA_LARGE],
  ["ring", "card", WCAG.AA_LARGE],
  ["primary", "card", WCAG.AA_LARGE],
];

/** Gradients — use sparingly (logo, AI glyph, celebratory moments). */
export const gradients = {
  brand: [palette.indigo, palette.lavender] as const,
  ai: [palette.indigo, palette.lavender, palette.sky] as const,
} as const;
