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
import { cachedOnboarded, fetchProfile, type ProfileRow } from "./profile";

export type AuthStatus = "unconfigured" | "loading" | "signed_out" | "signed_in";
export type ProfileStatus = "idle" | "loading" | "ready" | "error";

export interface AuthContextValue {
  status: AuthStatus;
  session: Session | null;
  user: User | null;
  profile: ProfileRow | null;
  profileStatus: ProfileStatus;
  /** True once onboarding is complete (server value, or last known value while offline). */
  onboarded: boolean;
  /** Signed in through a password-reset link: must choose a new password first. */
  recovery: boolean;
  setRecovery: (v: boolean) => void;
  refreshProfile: () => Promise<void>;
  setProfile: (p: ProfileRow) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const supabase = getSupabase();
  const [status, setStatus] = useState<AuthStatus>(supabase ? "loading" : "unconfigured");
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfileState] = useState<ProfileRow | null>(null);
  const [profileStatus, setProfileStatus] = useState<ProfileStatus>("idle");
  const [onboardedFallback, setOnboardedFallback] = useState<boolean | null>(null);
  const [recovery, setRecovery] = useState(false);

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
      if (event === "SIGNED_OUT") {
        setRecovery(false);
        setProfileState(null);
        setProfileStatus("idle");
      }
    });
    return () => {
      alive = false;
      sub.subscription.unsubscribe();
    };
  }, [supabase]);

  const userId = session?.user.id ?? null;

  const refreshProfile = useCallback(async () => {
    if (!userId) return;
    setProfileStatus("loading");
    setOnboardedFallback(cachedOnboarded(userId));
    try {
      setProfileState(await fetchProfile(userId));
      setProfileStatus("ready");
    } catch {
      setProfileStatus("error");
    }
  }, [userId]);

  useEffect(() => {
    if (userId) void refreshProfile();
  }, [userId, refreshProfile]);

  const setProfile = useCallback((p: ProfileRow) => {
    setProfileState(p);
    setProfileStatus("ready");
  }, []);

  const onboarded =
    profileStatus === "ready" ? Boolean(profile?.onboarding_completed_at) : Boolean(onboardedFallback);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      session,
      user: session?.user ?? null,
      profile,
      profileStatus,
      onboarded,
      recovery,
      setRecovery,
      refreshProfile,
      setProfile,
    }),
    [status, session, profile, profileStatus, onboarded, recovery, refreshProfile, setProfile],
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
