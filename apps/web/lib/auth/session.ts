import "server-only";

import { redirect } from "next/navigation";
import { cache } from "react";
import { defaultProfile, type AppSession } from "../data/defaults";
import { getSupabaseServerClient } from "../supabase/server";

export interface CurrentUser {
  id: string;
  email: string | null;
  claims: Record<string, unknown>;
}

/** Verified current user for this request (memoised per render), or null. */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const supabase = await getSupabaseServerClient();
  if (!supabase) return null;
  const { data, error } = await supabase.auth.getClaims();
  const claims = data?.claims as Record<string, unknown> | undefined;
  if (error || !claims || typeof claims.sub !== "string") return null;
  return { id: claims.sub, email: typeof claims.email === "string" ? claims.email : null, claims };
});

/** Defence in depth behind proxy.ts: Server Components that need a user call this. */
export async function requireUser(next = "/overview"): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect(`/sign-in?next=${encodeURIComponent(next)}`);
  return user;
}

/** Profile + preferences for the signed-in student; tolerant of a fresh/missing database. */
export const getAppSession = cache(async (next = "/overview"): Promise<AppSession> => {
  const user = await requireUser(next);
  const supabase = await getSupabaseServerClient();
  const appMeta = (user.claims.app_metadata ?? {}) as { providers?: unknown };
  const providers = Array.isArray(appMeta.providers) ? appMeta.providers.filter((p): p is string => typeof p === "string") : [];
  let profile = defaultProfile();
  let preferences: AppSession["preferences"] = null;
  if (supabase) {
    const [p, prefs] = await Promise.all([
      supabase.from("profiles").select("*").eq("user_id", user.id).maybeSingle(),
      supabase.from("user_preferences").select("*").eq("user_id", user.id).maybeSingle(),
    ]);
    if (p.data) {
      const { preferred_name, country, grade_level, school_name, timezone, locale, grading_system, birth_year, onboarding_step, onboarding_completed_at, is_demo } = p.data;
      profile = { preferred_name, country, grade_level, school_name, timezone, locale, grading_system, birth_year, onboarding_step, onboarding_completed_at, is_demo };
    }
    preferences = prefs.data ?? null;
  }
  if (!profile.preferred_name) {
    const meta = (user.claims.user_metadata ?? {}) as Record<string, unknown>;
    const fromMeta = [meta.preferred_name, meta.full_name, meta.name].find((v): v is string => typeof v === "string" && v.trim().length > 0);
    if (fromMeta) profile = { ...profile, preferred_name: fromMeta.trim().split(/\s+/)[0] ?? fromMeta };
  }
  return { userId: user.id, email: user.email, providers, profile, preferences };
});
