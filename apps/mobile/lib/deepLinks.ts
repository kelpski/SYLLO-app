/**
 * Deep-link sanitising. Every incoming `werloo://…` (or legacy `zerrlo://…` / `syllo://…`) link, notification `url` and `next`
 * parameter goes through the shared `safeNextPath` (`@syllo/auth`, dot-segment fix), so a
 * crafted link can never send the student to an outside site or an unexpected screen. Pure.
 */
import { safeNextPath } from "@syllo/auth";

/** Current scheme first; old Zerrlo/Syllo links (widgets, notifications, emails already sent) map to the same paths. */
const ALLOWED_SCHEMES = ["werloo://", "exp+werloo://", "zerrlo://", "exp+zerrlo://", "syllo://", "exp+syllo://"];

/**
 * In-app path for a link, or `fallback`. Accepts `werloo://tasks/1`, legacy `zerrlo://` / `syllo://`, `/tasks/1`; rejects
 * http(s) and any other scheme. The OAuth/email callback route is allowed explicitly
 * (`safeNextPath` blocks `/auth/` for web redirects).
 */
export function safeAppPath(input: unknown, fallback = "/"): string {
  if (typeof input !== "string") return fallback;
  let raw = input.trim();
  const scheme = ALLOWED_SCHEMES.find((s) => raw.toLowerCase().startsWith(s));
  if (scheme) raw = `/${raw.slice(scheme.length).replace(/^\/+/, "")}`;
  else if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) return fallback;
  if (raw === "/auth/callback" || raw.startsWith("/auth/callback?")) {
    const checked = safeNextPath(raw.replace("/auth/", "/x-auth/"), "");
    return checked ? checked.replace("/x-auth/", "/auth/") : fallback;
  }
  return safeNextPath(raw, fallback);
}
