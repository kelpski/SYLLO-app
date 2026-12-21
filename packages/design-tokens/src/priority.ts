/**
 * Colour mapping per priority level. Values reference the semantic theme roles so priority
 * colours stay consistent with status colours (urgent coral, warning amber, primary indigo).
 */
import { themes, type ThemeName } from "./colors";

/** Mirrors `PRIORITY_LEVELS` in @syllo/types (kept dependency-free here). */
export const PRIORITY_LEVEL_KEYS = ["critical", "high", "medium", "low"] as const;
export type PriorityLevelKey = (typeof PRIORITY_LEVEL_KEYS)[number];

export interface PriorityColor {
  /** Indicator dot / bar / border. */
  solid: string;
  /** Text on `solid`. */
  onSolid: string;
  /** Tinted badge background. */
  soft: string;
  /** Text on `soft` / cards (AA). */
  text: string;
}

function build(theme: ThemeName): Record<PriorityLevelKey, PriorityColor> {
  const t = themes[theme];
  return {
    critical: { solid: t.urgentSolid, onSolid: t.urgentForeground, soft: t.urgentSoft, text: t.urgentText },
    high: { solid: t.warning, onSolid: t.warningForeground, soft: t.warningSoft, text: t.warningText },
    medium: { solid: t.primary, onSolid: t.primaryForeground, soft: t.primarySoft, text: t.primaryText },
    low: { solid: t.foregroundMuted, onSolid: t.card, soft: t.backgroundSecondary, text: t.foregroundSecondary },
  };
}

// Note: brand coral with white text is only ~3:1, so `critical.solid` uses the deeper
// destructive fill (`urgentSolid`) that is AA with white.
export const priorityColors: Record<ThemeName, Record<PriorityLevelKey, PriorityColor>> = {
  light: build("light"),
  dark: build("dark"),
};

/** Suggested lucide icon per priority (PascalCase lucide component names). */
export const PRIORITY_ICONS: Record<PriorityLevelKey, string> = {
  critical: "Flame",
  high: "ArrowUp",
  medium: "Equal",
  low: "ArrowDown",
};
