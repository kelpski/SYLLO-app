import "server-only";

import { hmacSha256Hex, timingSafeEqualString } from "@syllo/api";

export const OAUTH_COOKIE = "syllo_google_oauth";
const MAX_AGE_S = 600;

function secret(): string | null {
  return process.env.INTEGRATION_TOKEN_ENCRYPTION_KEY?.trim() || null;
}

/** Short-lived signed cookie value binding the OAuth state + PKCE verifier to this user. */
export async function sealOAuthCookie(payload: { state: string; verifier: string; userId: string; returnTo: string }): Promise<string> {
  const key = secret();
  if (!key) throw new Error("INTEGRATION_TOKEN_ENCRYPTION_KEY missing");
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Date.now() + MAX_AGE_S * 1000 })).toString("base64url");
  return `${body}.${await hmacSha256Hex(key, body)}`;
}

export async function openOAuthCookie(value: string | undefined): Promise<{ state: string; verifier: string; userId: string; returnTo: string } | null> {
  const key = secret();
  if (!value || !key) return null;
  const [body, sig] = value.split(".");
  if (!body || !sig || !(await timingSafeEqualString(sig, await hmacSha256Hex(key, body)))) return null;
  try {
    const data = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as { state: string; verifier: string; userId: string; returnTo: string; exp: number };
    return data.exp > Date.now() ? data : null;
  } catch {
    return null;
  }
}

export const oauthCookieOptions = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/api/v1/integrations/google", maxAge: MAX_AGE_S };
