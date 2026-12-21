import type { AuthenticatedUser } from "./handler";

/** Builds an {@link AuthenticatedUser} from verified Supabase JWT claims. */
export function userFromClaims(claims: Record<string, unknown> | null | undefined): AuthenticatedUser | null {
  if (!claims) return null;
  const sub = claims.sub;
  if (typeof sub !== "string" || sub.length === 0) return null;
  const role = typeof claims.role === "string" ? claims.role : "authenticated";
  if (role !== "authenticated") return null;
  return {
    id: sub,
    email: typeof claims.email === "string" && claims.email.length > 0 ? claims.email : null,
    role,
    aal: typeof claims.aal === "string" ? claims.aal : null,
    sessionId: typeof claims.session_id === "string" ? claims.session_id : null,
    isAnonymous: claims.is_anonymous === true,
    claims,
  };
}

/** The shape returned by `GET /api/v1/me`. */
export interface SessionInfo {
  user: {
    id: string;
    email: string | null;
    isAnonymous: boolean;
    providers: string[];
    lastSignInAt: string | null;
  };
  session: {
    via: "cookie" | "bearer";
    aal: string | null;
    expiresAt: string | null;
    authenticatedAt: string | null;
  };
}

export function sessionInfo(user: AuthenticatedUser, via: "cookie" | "bearer"): SessionInfo {
  const c = user.claims;
  const appMeta = (c.app_metadata ?? {}) as { providers?: unknown; provider?: unknown };
  const providers = Array.isArray(appMeta.providers)
    ? appMeta.providers.filter((p): p is string => typeof p === "string")
    : typeof appMeta.provider === "string"
      ? [appMeta.provider]
      : [];
  const amr = Array.isArray(c.amr) ? (c.amr as Array<{ timestamp?: unknown }>) : [];
  const times = amr.map((e) => (typeof e?.timestamp === "number" ? e.timestamp : null)).filter((t): t is number => t !== null);
  const authAt = times.length ? Math.max(...times) : null;
  const exp = typeof c.exp === "number" ? c.exp : null;
  return {
    user: {
      id: user.id,
      email: user.email,
      isAnonymous: user.isAnonymous,
      providers,
      lastSignInAt: authAt ? new Date(authAt * 1000).toISOString() : null,
    },
    session: {
      via,
      aal: user.aal,
      expiresAt: exp ? new Date(exp * 1000).toISOString() : null,
      authenticatedAt: authAt ? new Date(authAt * 1000).toISOString() : null,
    },
  };
}
