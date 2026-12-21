"use client";

import { useCallback, useSyncExternalStore } from "react";
import type { ThemePreference } from "@syllo/types";
import { parseTheme, THEME_COOKIE, THEME_STORAGE_KEY } from "./theme";

const listeners = new Set<() => void>();

function read(): ThemePreference {
  return parseTheme(document.documentElement.getAttribute("data-theme"));
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  media.addEventListener("change", cb);
  return () => {
    listeners.delete(cb);
    media.removeEventListener("change", cb);
  };
}

export function applyTheme(pref: ThemePreference) {
  document.documentElement.setAttribute("data-theme", pref);
  try {
    localStorage.setItem(THEME_STORAGE_KEY, pref);
  } catch {
    // storage unavailable (private mode) — the cookie still persists the choice
  }
  const secure = location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${THEME_COOKIE}=${pref}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
  listeners.forEach((l) => l());
}

/** Current preference and the resolved (painted) theme. */
export function useTheme(serverPreference: ThemePreference = "system") {
  const preference = useSyncExternalStore(subscribe, read, () => serverPreference);
  const prefersDark = useSyncExternalStore(
    subscribe,
    () => window.matchMedia("(prefers-color-scheme: dark)").matches,
    () => false,
  );
  const resolved: "light" | "dark" = preference === "system" ? (prefersDark ? "dark" : "light") : preference;
  const setTheme = useCallback((pref: ThemePreference) => applyTheme(pref), []);
  return { preference, resolved, setTheme };
}
