/** Subtle elevation. Web shadows are CSS strings; native shadows are RN style objects. */
import type { ThemeName } from "./colors";

export const SHADOW_KEYS = ["xs", "card", "elevated", "popover", "focus", "glow-ai"] as const;
export type ShadowKey = (typeof SHADOW_KEYS)[number];

export const shadows: Record<ThemeName, Record<ShadowKey, string>> = {
  light: {
    xs: "0 1px 2px rgba(17, 24, 39, 0.05)",
    card: "0 1px 2px rgba(17, 24, 39, 0.04), 0 1px 3px rgba(17, 24, 39, 0.03)",
    elevated: "0 2px 6px rgba(17, 24, 39, 0.04), 0 10px 24px -8px rgba(17, 24, 39, 0.10)",
    popover: "0 4px 12px rgba(17, 24, 39, 0.06), 0 20px 40px -12px rgba(17, 24, 39, 0.18)",
    focus: "0 0 0 3px rgba(99, 91, 255, 0.30)",
    "glow-ai": "0 0 0 1px rgba(99, 91, 255, 0.14), 0 6px 24px -6px rgba(88, 196, 255, 0.45)",
  },
  dark: {
    xs: "0 1px 2px rgba(0, 0, 0, 0.30)",
    card: "inset 0 1px 0 rgba(255, 255, 255, 0.03), 0 1px 2px rgba(0, 0, 0, 0.30)",
    elevated: "inset 0 1px 0 rgba(255, 255, 255, 0.04), 0 12px 28px -8px rgba(0, 0, 0, 0.55)",
    popover: "inset 0 1px 0 rgba(255, 255, 255, 0.05), 0 24px 48px -12px rgba(0, 0, 0, 0.65)",
    focus: "0 0 0 3px rgba(143, 136, 255, 0.40)",
    "glow-ai": "0 0 0 1px rgba(184, 165, 255, 0.18), 0 8px 32px -6px rgba(88, 196, 255, 0.40)",
  },
};

export interface NativeShadow {
  shadowColor: string;
  shadowOffset: { width: number; height: number };
  shadowOpacity: number;
  shadowRadius: number;
  /** Android */
  elevation: number;
}

export const nativeShadows: Record<ThemeName, Record<"card" | "elevated" | "popover", NativeShadow>> = {
  light: {
    card: { shadowColor: "#111827", shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.06, shadowRadius: 3, elevation: 1 },
    elevated: { shadowColor: "#111827", shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.1, shadowRadius: 16, elevation: 4 },
    popover: { shadowColor: "#111827", shadowOffset: { width: 0, height: 16 }, shadowOpacity: 0.16, shadowRadius: 28, elevation: 8 },
  },
  dark: {
    card: { shadowColor: "#000000", shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.3, shadowRadius: 2, elevation: 1 },
    elevated: { shadowColor: "#000000", shadowOffset: { width: 0, height: 10 }, shadowOpacity: 0.45, shadowRadius: 18, elevation: 4 },
    popover: { shadowColor: "#000000", shadowOffset: { width: 0, height: 18 }, shadowOpacity: 0.55, shadowRadius: 30, elevation: 8 },
  },
};
