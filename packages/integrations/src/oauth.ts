/** OAuth 2.0 helpers: PKCE (RFC 7636, S256), state, token responses. */
import { IntegrationError, errorFromStatus } from "./errors";
import type { FetchLike, OAuthTokens } from "./types";

function b64url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function randomUrlSafe(bytes = 32): string {
  const buf = new Uint8Array(bytes);
  globalThis.crypto.getRandomValues(buf);
  return b64url(buf);
}

export interface PkcePair {
  codeVerifier: string;
  codeChallenge: string;
  method: "S256";
}

export async function createPkcePair(): Promise<PkcePair> {
  const codeVerifier = randomUrlSafe(48); // 64 chars, within 43..128
  return { codeVerifier, codeChallenge: await pkceChallenge(codeVerifier), method: "S256" };
}

export async function pkceChallenge(verifier: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return b64url(new Uint8Array(digest));
}

export function createOAuthState(): string {
  return randomUrlSafe(24);
}

interface RawTokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  token_type?: string;
}

export async function postTokenRequest(
  fetchFn: FetchLike,
  url: string,
  params: Record<string, string>,
  provider: string,
  now: () => Date,
): Promise<OAuthTokens> {
  const res = await fetchFn(url, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams(params).toString(),
  });
  const text = await res.text();
  if (!res.ok) throw errorFromStatus(res.status, text, provider);
  let json: RawTokenResponse;
  try {
    json = JSON.parse(text) as RawTokenResponse;
  } catch {
    throw new IntegrationError(`${provider}: invalid token response`, "invalid_response", res.status);
  }
  if (!json.access_token) throw new IntegrationError(`${provider}: no access token`, "invalid_response", res.status);
  return {
    accessToken: json.access_token,
    refreshToken: json.refresh_token ?? null,
    expiresAt: typeof json.expires_in === "number" ? new Date(now().getTime() + json.expires_in * 1000).toISOString() : null,
    scope: json.scope ?? null,
    tokenType: json.token_type ?? "Bearer",
  };
}

/** True when the access token expires within `skewMs` (default 60 s). */
export function isTokenExpiring(tokens: OAuthTokens, now: Date, skewMs = 60_000): boolean {
  return tokens.expiresAt !== null && Date.parse(tokens.expiresAt) - skewMs <= now.getTime();
}
