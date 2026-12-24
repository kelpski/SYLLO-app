/**
 * Content-Security-Policy for the web app. Built per request in `proxy.ts` with a fresh nonce
 * (Next.js applies the nonce to its own scripts automatically).
 *
 * Allowed third parties:
 * - Supabase (REST, Auth, Storage, Realtime websockets)
 * - Stripe.js + Checkout/3DS frames (stage: monetisation)
 * - OAuth provider hosts as form targets (Google, Apple) for no-JS form posts that redirect
 * - the Sentry ingest origin from NEXT_PUBLIC_SENTRY_DSN (connect-src only), when monitoring is on
 */
export interface CspOptions {
  nonce: string;
  supabaseUrl?: string | null;
  isDev?: boolean;
  reportUri?: string | null;
  /** NEXT_PUBLIC_SENTRY_DSN; its origin is added to connect-src. */
  sentryDsn?: string | null;
}

/** `https://<key>@o1.ingest.de.sentry.io/2` → `https://o1.ingest.de.sentry.io` (null when invalid/insecure). */
export function sentryIngestOrigin(dsn: string | null | undefined): string | null {
  if (!dsn) return null;
  try {
    const u = new URL(dsn);
    if (u.protocol !== "https:") return null;
    return u.origin;
  } catch {
    return null;
  }
}

function origins(supabaseUrl: string | null | undefined): { http: string[]; ws: string[] } {
  if (!supabaseUrl) return { http: [], ws: [] };
  try {
    const u = new URL(supabaseUrl);
    const wsProto = u.protocol === "https:" ? "wss:" : "ws:";
    return { http: [u.origin], ws: [`${wsProto}//${u.host}`] };
  } catch {
    return { http: [], ws: [] };
  }
}

export function buildCsp({ nonce, supabaseUrl, isDev = false, reportUri, sentryDsn }: CspOptions): string {
  const sb = origins(supabaseUrl);
  const sentry = sentryIngestOrigin(sentryDsn);
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", "https://js.stripe.com", ...(isDev ? ["'unsafe-eval'"] : [])],
    // Inline style attributes are used by React/motion/cmdk; scripts stay nonce-locked.
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:", ...sb.http, "https://*.stripe.com", "https://lh3.googleusercontent.com"],
    "font-src": ["'self'", "data:"],
    "connect-src": ["'self'", ...sb.http, ...sb.ws, "https://api.stripe.com", ...(sentry ? [sentry] : []), ...(isDev ? ["ws://localhost:*", "ws://127.0.0.1:*"] : [])],
    "frame-src": ["https://js.stripe.com", "https://hooks.stripe.com", "https://checkout.stripe.com"],
    "worker-src": ["'self'", "blob:"],
    "manifest-src": ["'self'"],
    "media-src": ["'self'", "blob:", ...sb.http],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'", ...sb.http, "https://accounts.google.com", "https://appleid.apple.com", "https://checkout.stripe.com"],
    "frame-ancestors": ["'none'"],
  };
  const parts = Object.entries(directives).map(([k, v]) => `${k} ${v.join(" ")}`);
  if (!isDev) parts.push("upgrade-insecure-requests");
  if (reportUri) parts.push(`report-uri ${reportUri}`);
  return parts.join("; ");
}

/** 128-bit random nonce, base64 encoded. Works in Node and edge runtimes. */
export function createNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}
