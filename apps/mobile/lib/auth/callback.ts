/**
 * Parses auth deep links (`werloo://auth/callback?...`) from OAuth redirects, email
 * confirmation and password-reset emails. Supports PKCE (`?code=`) and implicit-flow
 * fragments (`#access_token=`), plus error redirects.
 */
export interface AuthCallbackParams {
  code: string | null;
  accessToken: string | null;
  refreshToken: string | null;
  type: string | null;
  next: string | null;
  error: string | null;
  errorCode: string | null;
  errorDescription: string | null;
}

export function parseAuthCallback(url: string): AuthCallbackParams {
  const params = new Map<string, string>();
  const read = (part: string) => {
    for (const pair of part.split("&")) {
      if (!pair) continue;
      const i = pair.indexOf("=");
      const k = decodeURIComponent((i < 0 ? pair : pair.slice(0, i)).replace(/\+/g, " "));
      const v = i < 0 ? "" : decodeURIComponent(pair.slice(i + 1).replace(/\+/g, " "));
      params.set(k, v);
    }
  };
  const hashIdx = url.indexOf("#");
  const beforeHash = hashIdx >= 0 ? url.slice(0, hashIdx) : url;
  const qIdx = beforeHash.indexOf("?");
  if (qIdx >= 0) read(beforeHash.slice(qIdx + 1));
  if (hashIdx >= 0) read(url.slice(hashIdx + 1)); // fragment wins (implicit flow)
  const get = (k: string) => params.get(k) || null;
  return {
    code: get("code"),
    accessToken: get("access_token"),
    refreshToken: get("refresh_token"),
    type: get("type"),
    next: get("next"),
    error: get("error"),
    errorCode: get("error_code"),
    errorDescription: get("error_description"),
  };
}
