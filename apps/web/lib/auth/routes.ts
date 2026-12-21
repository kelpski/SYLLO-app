import { safeNextPath } from "@syllo/auth";

/** Pages for signed-out users; signed-in users are sent to the app instead. */
export const GUEST_ONLY_PATHS = ["/sign-in", "/sign-up", "/forgot-password"] as const;

/** Reachable without a session (the page itself handles both states). */
export const PUBLIC_PATHS = [...GUEST_ONLY_PATHS, "/reset-password", "/verify-email", "/auth", "/api"] as const;

/** Requires a session but must not trigger the onboarding redirect. */
export const ONBOARDING_PATH = "/onboarding";

export const SIGN_IN_PATH = "/sign-in";
export const HOME_PATH = "/overview";

function matches(pathname: string, base: string): boolean {
  return pathname === base || pathname.startsWith(`${base}/`);
}

export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.some((p) => matches(pathname, p));
}

export function isGuestOnlyPath(pathname: string): boolean {
  return GUEST_ONLY_PATHS.some((p) => matches(pathname, p));
}

export type RouteDecision = { action: "next" } | { action: "redirect"; to: string };

export interface RouteState {
  pathname: string;
  search: string;
  isAuthenticated: boolean;
  /** null = unknown (e.g. profiles table missing in dev): never block on it. */
  onboardingComplete: boolean | null;
  /** The `?next=` value on guest pages, if any. */
  nextParam?: string | null;
}

/** Pure routing policy used by proxy.ts. */
export function decideRoute(state: RouteState): RouteDecision {
  const { pathname, search, isAuthenticated, onboardingComplete } = state;

  if (!isAuthenticated) {
    if (isPublicPath(pathname)) return { action: "next" };
    if (pathname === "/" || pathname === HOME_PATH) return { action: "redirect", to: SIGN_IN_PATH };
    const next = safeNextPath(`${pathname}${search}`, HOME_PATH);
    const to = `${SIGN_IN_PATH}?next=${encodeURIComponent(next)}`;
    return { action: "redirect", to };
  }

  if (isGuestOnlyPath(pathname)) {
    const target = onboardingComplete === false ? ONBOARDING_PATH : safeNextPath(state.nextParam, HOME_PATH);
    return { action: "redirect", to: target };
  }

  if (isPublicPath(pathname)) return { action: "next" };

  if (matches(pathname, ONBOARDING_PATH)) {
    return onboardingComplete === true ? { action: "redirect", to: HOME_PATH } : { action: "next" };
  }

  if (onboardingComplete === false) return { action: "redirect", to: ONBOARDING_PATH };
  return { action: "next" };
}
