/** Maximum accepted length of an access token (Supabase JWTs are ~1–2 KB). */
export const MAX_BEARER_TOKEN_LENGTH = 8192;

const JWT_SHAPE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*$/;

/**
 * Extracts a bearer token from an `Authorization` header value. Returns null when the header is
 * missing, uses another scheme, or the token is not JWT-shaped. Signature verification happens
 * later (Supabase `auth.getClaims`).
 */
export function extractBearerToken(headerValue: string | null | undefined): string | null {
  if (!headerValue) return null;
  const match = /^\s*Bearer\s+(\S+)\s*$/i.exec(headerValue);
  const token = match?.[1];
  if (!token || token.length > MAX_BEARER_TOKEN_LENGTH) return null;
  return JWT_SHAPE.test(token) ? token : null;
}

/** Same as {@link extractBearerToken} but reads from a Headers-like object. */
export function bearerTokenFromHeaders(headers: { get(name: string): string | null }): string | null {
  return extractBearerToken(headers.get("authorization"));
}
