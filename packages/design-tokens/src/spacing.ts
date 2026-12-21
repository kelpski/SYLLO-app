/** 4px spacing grid (px). Keys follow Tailwind's numeric scale (1 = 4px). */
export const spacing = {
  0: 0,
  px: 1,
  0.5: 2,
  1: 4,
  1.5: 6,
  2: 8,
  2.5: 10,
  3: 12,
  3.5: 14,
  4: 16,
  5: 20,
  6: 24,
  7: 28,
  8: 32,
  10: 40,
  12: 48,
  14: 56,
  16: 64,
  20: 80,
  24: 96,
} as const;
export type SpacingKey = keyof typeof spacing;

/** Semantic spacing (px). */
export const layout = {
  pagePaddingMobile: 20,
  pagePaddingDesktop: 32,
  cardPadding: 20,
  cardPaddingCompact: 16,
  sectionGap: 32,
  stackGap: 12,
  inlineGap: 8,
  /** Minimum touch target (Apple HIG 44pt, Material 48dp → 44 as floor). */
  minTouchTarget: 44,
  sidebarWidth: 264,
  sidebarCollapsedWidth: 72,
  contentMaxWidth: 1200,
} as const;
