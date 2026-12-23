/**
 * Theme: system / light / dark preference (persisted locally for first paint and synced to
 * `user_preferences.theme` by `usePreferenceSync`), resolved colour scheme, semantic colours
 * (shared `@syllo/design-tokens`), NativeWind CSS variables for `className`, and reduced motion
 * (OS setting OR the in-app `user_preferences.reduced_motion` switch).
 */
import type { ThemePreference } from "@syllo/types";
import * as SystemUI from "expo-system-ui";
import Storage from "expo-sqlite/kv-store";
import { colorScheme as nwColorScheme, vars } from "nativewind";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { AccessibilityInfo, useColorScheme, View } from "react-native";

import { nativeCssVariables, semantic, type ColorSchemeName, type SemanticColors } from "@/theme/tokens";

const PREF_KEY = "syllo.theme.preference";

export interface ThemeContextValue {
  preference: ThemePreference;
  setPreference: (p: ThemePreference) => void;
  scheme: ColorSchemeName;
  colors: SemanticColors;
  isDark: boolean;
  reducedMotion: boolean;
  /** In-app "reduce motion" override (user_preferences.reduced_motion). */
  setAppReducedMotion: (v: boolean) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function readStoredPreference(): ThemePreference {
  try {
    const v = Storage.getItemSync(PREF_KEY);
    return v === "light" || v === "dark" || v === "system" ? v : "system";
  } catch {
    return "system";
  }
}

const cssVars = { light: vars(nativeCssVariables.light), dark: vars(nativeCssVariables.dark) };

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [preference, setPreferenceState] = useState<ThemePreference>(readStoredPreference);
  const system = useColorScheme();
  const [osReducedMotion, setReducedMotion] = useState(false);
  const [appReducedMotion, setAppReducedMotion] = useState(false);
  const reducedMotion = osReducedMotion || appReducedMotion;

  // Keep NativeWind (`dark:` variants) and RN Appearance (native controls) in sync.
  useEffect(() => {
    nwColorScheme.set(preference);
  }, [preference]);

  const scheme: ColorSchemeName =
    preference === "system" ? (system === "dark" ? "dark" : "light") : preference;
  const colors = semantic[scheme];

  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(colors.background);
  }, [colors.background]);

  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setReducedMotion);
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setReducedMotion);
    return () => sub.remove();
  }, []);

  const setPreference = useCallback((p: ThemePreference) => {
    setPreferenceState(p);
    void Storage.setItemAsync(PREF_KEY, p);
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({ preference, setPreference, scheme, colors, isDark: scheme === "dark", reducedMotion, setAppReducedMotion }),
    [preference, setPreference, scheme, colors, reducedMotion],
  );

  return (
    <ThemeContext.Provider value={value}>
      <View style={[{ flex: 1, backgroundColor: colors.background }, cssVars[scheme]]}>{children}</View>
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used inside <ThemeProvider>.");
  return ctx;
}
