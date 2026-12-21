import "server-only";

import { clientIp, type RateLimitRule } from "@syllo/api";
import { headers } from "next/headers";
import { rateLimiter } from "../api/server";

/**
 * Rate-limits a Server Action by client IP and (optionally) a normalised identifier such as an
 * email address. Identifiers are hashed into the key so raw emails never sit in memory maps.
 */
export async function isActionRateLimited(action: string, rule: RateLimitRule, identifier?: string): Promise<boolean> {
  const h = await headers();
  const ip = clientIp(h);
  const byIp = await rateLimiter.consume(`action:${action}:ip:${ip}`, rule);
  if (!byIp.allowed) return true;
  if (identifier) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(identifier.toLowerCase()));
    const id = Array.from(new Uint8Array(digest).slice(0, 12), (b) => b.toString(16).padStart(2, "0")).join("");
    const byId = await rateLimiter.consume(`action:${action}:id:${id}`, rule);
    if (!byId.allowed) return true;
  }
  return false;
}

/** Rejects cross-site form posts (defence in depth on top of SameSite cookies + Next's action checks). */
export async function isSameOrigin(): Promise<boolean> {
  const h = await headers();
  const origin = h.get("origin");
  if (!origin) return true; // same-origin navigations may omit it
  const host = h.get("x-forwarded-host") ?? h.get("host");
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}
