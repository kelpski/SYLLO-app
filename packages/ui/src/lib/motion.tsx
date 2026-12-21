"use client";
import { MotionConfig, useReducedMotionConfig } from "motion/react";
import type { ReactNode } from "react";

export type ReducedMotionSetting = "user" | "always" | "never";

/**
 * Wrap the app once. `reducedMotion="user"` follows the OS setting; pass "always" when the
 * student enabled "Reduce motion" in Syllo settings (also set `data-reduced-motion="true"` on
 * <html> so CSS animations stop too).
 */
export function MotionProvider({ reducedMotion = "user", children }: { reducedMotion?: ReducedMotionSetting; children: ReactNode }) {
  return <MotionConfig reducedMotion={reducedMotion}>{children}</MotionConfig>;
}

/** True when animations should be minimised (OS setting or MotionProvider override). */
export function useShouldReduceMotion(): boolean {
  return useReducedMotionConfig() ?? false;
}
