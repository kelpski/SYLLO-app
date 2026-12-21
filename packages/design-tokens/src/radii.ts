/** Corner radii (px). Cards sit at 14–24px. */
export const radii = {
  none: 0,
  xs: 6,
  sm: 8,
  md: 10,
  /** Inputs, buttons. */
  control: 12,
  /** Compact cards, list items. */
  lg: 14,
  /** Default cards. */
  card: 18,
  xl: 20,
  /** Sheets, dialogs, hero cards. */
  "2xl": 24,
  full: 9999,
} as const;
export type RadiusKey = keyof typeof radii;
