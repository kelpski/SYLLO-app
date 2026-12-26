import type { ThemePreference } from "@syllo/types";

export const THEME_COOKIE = "syllo-theme";
export const THEME_STORAGE_KEY = "syllo-theme";
export const THEME_PREFERENCES: readonly ThemePreference[] = ["system", "light", "dark"];

export function parseTheme(value: unknown): ThemePreference {
  return value === "light" || value === "dark" || value === "system" ? value : "system";
}

/**
 * Runs in <head> before first paint. The server already renders `data-theme` from the cookie;
 * this only restores a preference kept in localStorage when the cookie is missing (e.g. cleared),
 * and re-syncs the cookie. "system" is resolved by CSS (prefers-color-scheme), so no flash.
 * Storage can throw (private mode, blocked cookies); the server-rendered theme then simply stays.
 */
export const THEME_BOOTSTRAP_SCRIPT = `(function(){try{var k=${JSON.stringify(THEME_STORAGE_KEY)},c=${JSON.stringify(THEME_COOKIE)};var s=localStorage.getItem(k);var hasCookie=document.cookie.split('; ').some(function(x){return x.indexOf(c+'=')===0});if(!hasCookie&&(s==='light'||s==='dark'||s==='system')){document.documentElement.setAttribute('data-theme',s);document.cookie=c+'='+s+'; Path=/; Max-Age=31536000; SameSite=Lax';}}catch(e){}})();`;
