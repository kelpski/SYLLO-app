import "server-only";

import { redirect } from "next/navigation";
import { cache } from "react";
import type { ShellUser } from "@/components/shell/types";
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

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters = parts.length > 1 ? [parts[0]![0], parts[parts.length - 1]![0]] : [parts[0]?.[0], parts[0]?.[1]];
  return letters.filter(Boolean).join("").toUpperCase() || "S";
}

/** Data the app shell needs. Profile lookups tolerate a missing table during development. */
export const getShellUser = cache(async (): Promise<ShellUser> => {
  const user = await requireUser();
  const supabase = await getSupabaseServerClient();
  let preferredName: string | null = null;
  if (supabase) {
    // TODO(stage2): use the typed profiles repository from @syllo/database.
    const { data } = await supabase.from("profiles").select("preferred_name").eq("user_id", user.id).maybeSingle();
    preferredName = (data as { preferred_name?: string | null } | null)?.preferred_name ?? null;
  }
  const meta = (user.claims.user_metadata ?? {}) as { preferred_name?: unknown; full_name?: unknown; name?: unknown };
  const fromMeta = [meta.preferred_name, meta.full_name, meta.name].find((v): v is string => typeof v === "string" && v.trim().length > 0);
  const displayName = preferredName ?? fromMeta ?? user.email?.split("@")[0] ?? "Syllo";
  return { id: user.id, email: user.email, displayName, initials: initialsOf(displayName), plan: "free" };
});
