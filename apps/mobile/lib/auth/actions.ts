/**
 * Auth actions (email/password, Google & Apple, password reset, sign-out).
 * All return `{ ok: true } | { ok: false, error: AuthErrorKey }` — UI shows translated text.
 */
import * as AppleAuthentication from "expo-apple-authentication";
import * as Crypto from "expo-crypto";
import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import { Platform } from "react-native";

import { getSupabase } from "../supabase";
import { parseAuthCallback } from "./callback";
import { authErrorKey, type AuthErrorKey } from "./errors";

WebBrowser.maybeCompleteAuthSession();

export type AuthResult<T = object> = ({ ok: true } & T) | { ok: false; error: AuthErrorKey };

/** Consent document versions recorded at sign-up. TODO(stage2): from `@syllo/auth` config. */
export const TERMS_VERSION = "2026-12";
export const PRIVACY_VERSION = "2026-12";

export function authRedirectUrl(next?: "reset"): string {
  return Linking.createURL("auth/callback", next ? { queryParams: { next } } : undefined);
}

function fail(error: unknown): { ok: false; error: AuthErrorKey } {
  return { ok: false, error: authErrorKey(error) };
}

const notConfigured = { ok: false, error: "authError.notConfigured" } as const;

export async function signInWithPassword(email: string, password: string): Promise<AuthResult> {
  const supabase = getSupabase();
  if (!supabase) return notConfigured;
  const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
  return error ? fail(error) : { ok: true };
}

export interface SignUpInput {
  email: string;
  password: string;
  preferredName: string;
  birthYear: number;
  locale: string;
  timezone: string;
}

/** `needsVerification` is true when the project requires email confirmation (no session yet). */
export async function signUp(input: SignUpInput): Promise<AuthResult<{ needsVerification: boolean }>> {
  const supabase = getSupabase();
  if (!supabase) return notConfigured;
  const acceptedAt = new Date().toISOString();
  const { data, error } = await supabase.auth.signUp({
    email: input.email.trim(),
    password: input.password,
    options: {
      emailRedirectTo: authRedirectUrl(),
      // Read by the `handle_new_user` trigger to create the profile row.
      // TODO(stage2): confirm metadata keys with the database migration.
      data: {
        preferred_name: input.preferredName.trim(),
        birth_year: input.birthYear,
        locale: input.locale,
        timezone: input.timezone,
        terms_version: TERMS_VERSION,
        privacy_version: PRIVACY_VERSION,
        terms_accepted_at: acceptedAt,
        privacy_accepted_at: acceptedAt,
      },
    },
  });
  if (error) return fail(error);
  // Supabase returns a user with no identities when the email is already registered (anti-enumeration).
  if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
    return { ok: false, error: "authError.userExists" };
  }
  return { ok: true, needsVerification: !data.session };
}

export async function resendVerification(email: string): Promise<AuthResult> {
  const supabase = getSupabase();
  if (!supabase) return notConfigured;
  const { error } = await supabase.auth.resend({
    type: "signup",
    email: email.trim(),
    options: { emailRedirectTo: authRedirectUrl() },
  });
  return error ? fail(error) : { ok: true };
}

export async function requestPasswordReset(email: string): Promise<AuthResult> {
  const supabase = getSupabase();
  if (!supabase) return notConfigured;
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: authRedirectUrl("reset") });
  return error ? fail(error) : { ok: true };
}

export async function updatePassword(password: string): Promise<AuthResult> {
  const supabase = getSupabase();
  if (!supabase) return notConfigured;
  const { error } = await supabase.auth.updateUser({ password });
  return error ? fail(error) : { ok: true };
}

// ── deep-link callback ────────────────────────────────────────────────────────

const exchangedCodes = new Set<string>();

/**
 * Completes a session from an auth redirect URL. Safe to call twice for the same URL (the
 * OAuth browser result and the router deep link can both deliver it on Android).
 */
export async function completeAuthFromUrl(url: string): Promise<AuthResult<{ recovery: boolean }>> {
  const supabase = getSupabase();
  if (!supabase) return notConfigured;
  const p = parseAuthCallback(url);
  const recovery = p.next === "reset" || p.type === "recovery";
  if (p.error || p.errorCode) {
    return fail({ code: p.errorCode ?? p.error ?? undefined, message: p.errorDescription ?? undefined });
  }
  if (p.code) {
    if (exchangedCodes.has(p.code)) return { ok: true, recovery };
    exchangedCodes.add(p.code);
    const { error } = await supabase.auth.exchangeCodeForSession(p.code);
    if (error) {
      const { data } = await supabase.auth.getSession();
      if (data.session) return { ok: true, recovery }; // already exchanged by the other path
      exchangedCodes.delete(p.code);
      return fail(error);
    }
    return { ok: true, recovery };
  }
  if (p.accessToken && p.refreshToken) {
    const { error } = await supabase.auth.setSession({ access_token: p.accessToken, refresh_token: p.refreshToken });
    return error ? fail(error) : { ok: true, recovery };
  }
  return { ok: false, error: "authError.linkInvalid" };
}

// ── OAuth ─────────────────────────────────────────────────────────────────────

/** Browser-based OAuth (Google everywhere, Apple on Android). */
export async function signInWithOAuthBrowser(provider: "google" | "apple"): Promise<AuthResult> {
  const supabase = getSupabase();
  if (!supabase) return notConfigured;
  const redirectTo = authRedirectUrl();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider,
    options: {
      redirectTo,
      skipBrowserRedirect: true,
      ...(provider === "google" ? { queryParams: { prompt: "select_account" } } : {}),
    },
  });
  if (error || !data.url) return fail(error ?? { code: "provider_disabled" });
  const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
  if (result.type !== "success") return { ok: false, error: "authError.cancelled" };
  const done = await completeAuthFromUrl(result.url);
  return done.ok ? { ok: true } : done;
}

export async function isNativeAppleSignInAvailable(): Promise<boolean> {
  if (Platform.OS !== "ios") return false;
  try {
    return await AppleAuthentication.isAvailableAsync();
  } catch {
    return false;
  }
}

/** Native Sign in with Apple (iOS) → Supabase `signInWithIdToken` with a hashed nonce. */
export async function signInWithAppleNative(): Promise<AuthResult> {
  const supabase = getSupabase();
  if (!supabase) return notConfigured;
  try {
    const rawNonce = Crypto.randomUUID();
    const hashedNonce = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, rawNonce);
    const credential = await AppleAuthentication.signInAsync({
      requestedScopes: [
        AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
        AppleAuthentication.AppleAuthenticationScope.EMAIL,
      ],
      nonce: hashedNonce,
    });
    if (!credential.identityToken) return { ok: false, error: "authError.unknown" };
    const { error } = await supabase.auth.signInWithIdToken({
      provider: "apple",
      token: credential.identityToken,
      nonce: rawNonce,
    });
    if (error) return fail(error);
    // Apple shares the name only on the very first authorisation — keep it.
    const given = credential.fullName?.givenName?.trim();
    if (given) await supabase.auth.updateUser({ data: { preferred_name: given } });
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function signOut(scope: "local" | "global" = "local"): Promise<AuthResult> {
  const supabase = getSupabase();
  if (!supabase) return notConfigured;
  const { error } = await supabase.auth.signOut({ scope });
  // A failed global revoke (offline) still signs out locally.
  if (error && scope === "global") {
    await supabase.auth.signOut({ scope: "local" });
    return fail(error);
  }
  return error ? fail(error) : { ok: true };
}
