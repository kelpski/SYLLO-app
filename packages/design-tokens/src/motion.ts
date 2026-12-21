/**
 * Motion tokens. Purposeful and short (120–320ms). Every animation must have a reduced-motion
 * fallback: use `reducedMotionDuration` / `motionDuration(key, reduced)` or Motion's
 * `useReducedMotion()` on web and `AccessibilityInfo.isReduceMotionEnabled()` on native.
 */

export const durations = {
  instant: 80,
  fast: 120,
  base: 180,
  moderate: 240,
  slow: 320,
  /** Celebrations only. */
  celebrate: 900,
} as const;
export type DurationKey = keyof typeof durations;

/** Cubic-bezier control points. */
export const easings = {
  standard: [0.2, 0, 0, 1],
  out: [0.16, 1, 0.3, 1],
  in: [0.4, 0, 1, 1],
  inOut: [0.65, 0, 0.35, 1],
  emphasized: [0.3, 0, 0, 1.2],
} as const satisfies Record<string, readonly [number, number, number, number]>;
export type EasingKey = keyof typeof easings;

export const cssEasing = (key: EasingKey) => `cubic-bezier(${easings[key].join(", ")})`;

/** Spring presets (Motion / Reanimated compatible: stiffness, damping, mass). */
export const springs = {
  /** Buttons, toggles, chips. */
  snappy: { type: "spring", stiffness: 520, damping: 34, mass: 0.8 },
  /** Panels, sheets, layout changes. */
  gentle: { type: "spring", stiffness: 280, damping: 30, mass: 1 },
  /** Completion checkmarks — a touch of overshoot. */
  bouncy: { type: "spring", stiffness: 420, damping: 18, mass: 0.7 },
} as const;
export type SpringKey = keyof typeof springs;

/** Duration used for opacity-only fallbacks when reduced motion is requested. */
export const reducedMotionDuration = 0;

export function motionDuration(key: DurationKey, reducedMotion: boolean): number {
  return reducedMotion ? reducedMotionDuration : durations[key];
}

/** Seconds helper for Motion (`transition={{ duration: seconds("base") }}`). */
export const seconds = (key: DurationKey) => durations[key] / 1000;
