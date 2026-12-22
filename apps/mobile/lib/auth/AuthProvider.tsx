/**
 * Session + profile state for routing.
 *
 *   unconfigured → ConfigRequired screen
 *   signed_out   → (auth) stack
 *   signed_in & recovery → set a new password
 *   signed_in & !onboarded → onboarding
 *   signed_in & onboarded → tabs
 */
import type { Session, User } from "@supabase/supabase-js";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import { getSupabase } from "../supabase";
import { cachedOnboarded, fetchProfile, type ProfileRow, type ProfileState } from "./profile";

export type AuthStatus = "unconfigured" | "loading" | "signed_out" | "signed_in";
export type ProfileStatus = "idle" | "loading" | "ready" | "error";

export interface AuthContextValue {
  status: AuthStatus;
  session: Session | null;
  user: User | null;
  profile: ProfileRow | null;
  /** Terms + Privacy consent is on record (consent_records). */
  hasAcceptedTerms: boolean;
  profileStatus: ProfileStatus;
  /** True once onboarding is complete (server value, or last known value while offline). */
  onboarded: boolean;
  /** Signed in through a password-reset link: must choose a new password first. */
  recovery: boolean;
  setRecovery: (v: boolean) => void;
  refreshProfile: () => Promise<void>;
  setProfile: (p: ProfileState) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const supabase = getSupabase();
  const [status, setStatus] = useState<AuthStatus>(supabase ? "loading" : "unconfigured");
  const [session, setSession] = useState<Session | null>(null);
  const [recovery, setRecovery] = useState(false);
  /** Profile load state, tagged with the user it belongs to so a user switch never shows stale data. */
  const [loaded, setLoaded] = useState<{ userId: string; status: "ready" | "error"; state: ProfileState | null } | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  useEffect(() => {
    if (!supabase) return;
    let alive = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (!alive) return;
      setSession(data.session);
      setStatus(data.session ? "signed_in" : "signed_out");
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, next) => {
      setSession(next);
      setStatus(next ? "signed_in" : "signed_out");
      if (event === "PASSWORD_RECOVERY") setRecovery(true);
      if (event === "SIGNED_OUT") setRecovery(false);
    });
    return () => {
      alive = false;
      sub.subscription.unsubscribe();
    };
  }, [supabase]);

  const userId = session?.user.id ?? null;

  useEffect(() => {
    if (!userId) return;
    let alive = true;
    fetchProfile(userId).then(
      (p) => alive && setLoaded({ userId, status: "ready", state: p }),
      () => alive && setLoaded((prev) => ({ userId, status: "error", state: prev?.userId === userId ? prev.state : null })),
    );
    return () => {
      alive = false;
    };
  }, [userId, reloadNonce]);

  const current = loaded && loaded.userId === userId ? loaded : null;
  const profile = current?.state?.profile ?? null;
  const hasAcceptedTerms = current?.state?.hasAcceptedTerms ?? false;
  const profileStatus: ProfileStatus = !userId ? "idle" : current ? current.status : "loading";

  const refreshProfile = useCallback(async () => {
    setReloadNonce((n) => n + 1);
  }, []);

  const setProfile = useCallback(
    (p: ProfileState) => setLoaded({ userId: p.profile?.user_id ?? "", status: "ready", state: p }),
    [],
  );

  // While the profile is loading/unreachable, use the last known value (kv-store) so onboarded
  // students aren't sent back to onboarding when offline.
  const onboarded =
    profileStatus === "ready"
      ? Boolean(profile?.onboarding_completed_at)
      : Boolean(userId && cachedOnboarded(userId));

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      session,
      user: session?.user ?? null,
      profile,
      hasAcceptedTerms,
      profileStatus,
      onboarded,
      recovery,
      setRecovery,
      refreshProfile,
      setProfile,
    }),
    [status, session, profile, hasAcceptedTerms, profileStatus, onboarded, recovery, refreshProfile, setProfile],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>.");
  return ctx;
}

/** Preferred first name from the profile, falling back to sign-up metadata. */
export function useDisplayName(): string | null {
  const { profile, user } = useAuth();
  const meta = user?.user_metadata as { preferred_name?: string; full_name?: string } | undefined;
  return profile?.preferred_name ?? meta?.preferred_name ?? meta?.full_name?.split(" ")[0] ?? null;
}
