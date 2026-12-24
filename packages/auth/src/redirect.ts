/**
 * Redirect sanitising for `?next=` parameters. Only same-origin, absolute *paths* are allowed;
 * anything else (absolute URLs, protocol-relative `//evil.com`, backslash tricks, control
 * characters, auth endpoints that would loop) falls back to a safe default.
 */
export const DEFAULT_AFTER_SIGN_IN_PATH = "/overview";

const MAX_NEXT_LENGTH = 2048;
const BLOCKED_PREFIXES = ["/auth/", "/api/", "/sign-in", "/sign-up", "/_next/"];

export function safeNextPath(input: unknown, fallback: string = DEFAULT_AFTER_SIGN_IN_PATH): string {
  if (typeof input !== "string") return fallback;
  const raw = input.trim();
  if (raw.length === 0 || raw.length > MAX_NEXT_LENGTH) return fallback;
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) return fallback;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f\\]/.test(raw)) return fallback;

  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return fallback;
  }
  if (decoded.startsWith("//") || decoded.startsWith("/\\") || decoded.includes("\\")) return fallback;

  const base = "http://syllo.invalid";
  let url: URL;
  try {
    url = new URL(raw, base);
  } catch {
    return fallback;
  }
  if (url.origin !== base) return fallback;

  const path = url.pathname;
  // Dot segments are resolved by the URL parser, so "/a/..//evil.com" or "/.//evil.com" normalise
  // to "//evil.com" — protocol-relative, i.e. another host once the browser resolves it.
  if (path.startsWith("//") || path.startsWith("/\\")) return fallback;
  if (BLOCKED_PREFIXES.some((prefix) => path === prefix.replace(/\/$/, "") || path.startsWith(prefix))) {
    return fallback;
  }
  return `${path}${url.search}${url.hash}`;
}
