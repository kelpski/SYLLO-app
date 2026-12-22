export const REDUCED_MOTION_COOKIE = "syllo-reduced-motion";

/** Mirrors the reduced-motion preference to <html> and a cookie (read by the root layout). */
export function applyReducedMotion(enabled: boolean) {
  if (typeof document === "undefined") return;
  if (enabled) document.documentElement.setAttribute("data-reduced-motion", "true");
  else document.documentElement.removeAttribute("data-reduced-motion");
  document.cookie = `${REDUCED_MOTION_COOKIE}=${enabled ? "1" : "0"}; Path=/; Max-Age=31536000; SameSite=Lax`;
}
