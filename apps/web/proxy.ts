import { NextResponse, type NextRequest } from "next/server";
import { decideRoute } from "./lib/auth/routes";
import { getPublicSupabaseEnv } from "./lib/env";
import { buildCsp, createNonce } from "./lib/security/csp";
import { applyCookies, ONBOARDED_COOKIE, readOnboardingComplete, refreshSession } from "./lib/supabase/proxy";

/**
 * Runs before every page request:
 * 1. per-request CSP nonce;
 * 2. Supabase session refresh (cookies);
 * 3. route protection: anonymous → /sign-in?next=…, onboarding incomplete → /onboarding.
 */
export async function proxy(request: NextRequest) {
  const nonce = createNonce();
  const env = getPublicSupabaseEnv();
  const csp = buildCsp({ nonce, supabaseUrl: env?.url, isDev: process.env.NODE_ENV === "development", sentryDsn: process.env.NEXT_PUBLIC_SENTRY_DSN });

  const pendingCookies: { name: string; value: string; options: object }[] = [];
  const pendingHeaders: Record<string, string> = {};

  const forward = () => {
    const headers = new Headers(request.headers);
    headers.set("x-nonce", nonce);
    headers.set("content-security-policy", csp);
    headers.set("x-pathname", request.nextUrl.pathname);
    const res = NextResponse.next({ request: { headers } });
    res.headers.set("content-security-policy", csp);
    return res;
  };

  const finish = (res: NextResponse) => {
    applyCookies(res, pendingCookies, pendingHeaders);
    res.headers.set("content-security-policy", csp);
    return res;
  };

  const { pathname, search } = request.nextUrl;

  // Without Supabase there is no session: only public pages can render (they show a
  // configuration notice); everything else goes to sign-in.
  if (!env) {
    const decision = decideRoute({ pathname, search, isAuthenticated: false, onboardingComplete: null });
    if (decision.action === "redirect") return finish(NextResponse.redirect(new URL(decision.to, request.url)));
    return finish(forward());
  }

  const { userId, supabase } = await refreshSession(request, env, (cookies, headers) => {
    pendingCookies.push(...cookies);
    Object.assign(pendingHeaders, headers);
  });

  let onboardingComplete: boolean | null = null;
  if (userId) {
    const cached = request.cookies.get(ONBOARDED_COOKIE)?.value;
    if (cached === userId) {
      onboardingComplete = true;
    } else {
      onboardingComplete = await readOnboardingComplete(supabase, userId);
      if (onboardingComplete === true) {
        pendingCookies.push({
          name: ONBOARDED_COOKIE,
          value: userId,
          options: { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 30 },
        });
      }
    }
  }

  const decision = decideRoute({
    pathname,
    search,
    isAuthenticated: userId !== null,
    onboardingComplete,
    nextParam: request.nextUrl.searchParams.get("next"),
  });

  if (decision.action === "redirect") {
    const res = NextResponse.redirect(new URL(decision.to, request.url));
    res.headers.set("cache-control", "private, no-store");
    return finish(res);
  }
  const res = forward();
  if (userId) res.headers.set("cache-control", "private, no-store");
  return finish(res);
}

export const config = {
  matcher: [
    {
      source: "/((?!api/|_next/static|_next/image|favicon.ico|icon|apple-icon|robots.txt|manifest.webmanifest|.*\\.(?:png|jpg|jpeg|svg|webp|ico|woff2?)$).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
