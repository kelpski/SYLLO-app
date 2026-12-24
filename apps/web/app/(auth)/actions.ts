"use server";

import {
  authErrorKey,
  buildAuthCallbackUrl,
  checkAgeEligibility,
  fieldErrors,
  forgotPasswordSchema,
  isOAuthProvider,
  isProviderDisabledError,
  OAUTH_PROVIDER_CONFIG,
  resendVerificationSchema,
  resetPasswordSchema,
  safeNextPath,
  signInSchema,
  signUpSchema,
} from "@syllo/auth";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { isActionRateLimited, isSameOrigin } from "@/lib/auth/action-guard";
import type { FormState } from "@/lib/auth/form-state";
import { getSiteUrl, isDemoModeEnabled } from "@/lib/env";
import { getDemoCredentials } from "@/lib/env.server";
import { getAuthSettings } from "@/lib/supabase/auth-settings";
import { getSupabaseServerClient } from "@/lib/supabase/server";

/** Short-lived cookie carrying the email to the "check your inbox" page (keeps it out of URLs). */
const PENDING_EMAIL_COOKIE = "syllo-pending-email";

/** Current versions of the legal documents the user accepts at sign-up. */
const TERMS_VERSION = "2026-12";
const PRIVACY_VERSION = "2026-12";

const MINUTE = 60_000;

function formValues(formData: FormData, keys: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of keys) {
    const v = formData.get(k);
    if (typeof v === "string") out[k] = v;
  }
  return out;
}

const notConfigured: FormState = { status: "error", message: "auth.errors.notConfigured" };
const crossSite: FormState = { status: "error", message: "auth.errors.unknown" };
const rateLimited = { status: "error", message: "auth.errors.rateLimited" } as const;

export async function signInAction(_prev: FormState, formData: FormData): Promise<FormState> {
  if (!(await isSameOrigin())) return crossSite;
  const values = formValues(formData, ["email", "next"]);
  const parsed = signInSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { status: "error", fieldErrors: fieldErrors(parsed.error), values };

  if (await isActionRateLimited("sign-in", { limit: 10, windowMs: 10 * MINUTE }, parsed.data.email)) {
    return { ...rateLimited, values };
  }

  const supabase = await getSupabaseServerClient();
  if (!supabase) return notConfigured;

  const { error } = await supabase.auth.signInWithPassword({ email: parsed.data.email, password: parsed.data.password });
  if (error) {
    const key = authErrorKey(error);
    if (key === "auth.errors.emailNotConfirmed") {
      (await cookies()).set(PENDING_EMAIL_COOKIE, parsed.data.email, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 3600, path: "/" });
    }
    return { status: "error", message: key, values };
  }
  redirect(safeNextPath(parsed.data.next));
}

export async function signUpAction(_prev: FormState, formData: FormData): Promise<FormState> {
  if (!(await isSameOrigin())) return crossSite;
  const values = formValues(formData, ["email", "firstName", "birthYear", "next"]);
  const parsed = signUpSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { status: "error", fieldErrors: fieldErrors(parsed.error), values };
  const input = parsed.data;

  // Age gate (see packages/auth/src/age.ts — requires legal review before launch).
  const age = checkAgeEligibility(input.birthYear, input.country, new Date());
  if (!age.eligible) {
    return age.reason === "too_young"
      ? { status: "error", fieldErrors: { birthYear: "auth.errors.tooYoung" }, messageVars: { age: age.minimumAge }, values }
      : { status: "error", fieldErrors: { birthYear: "auth.errors.birthYearInvalid" }, values };
  }
  const ageConfirmed = formData.get("confirmAge") === "on";
  if (age.requiresParentalConsent) {
    // Birth year is ambiguous or below the consent age. The user may attest they have reached
    // the consent age only if that is possible for their birth year.
    if (age.possibleAge && age.possibleAge.max >= age.digitalConsentAge) {
      if (!ageConfirmed) return { status: "error", fieldErrors: { confirmAge: "auth.errors.confirmAgeRequired" }, values };
    } else {
      return {
        status: "error",
        fieldErrors: { birthYear: "auth.errors.parentalConsentRequired" },
        messageVars: { age: age.digitalConsentAge },
        values,
      };
    }
  }

  if (await isActionRateLimited("sign-up", { limit: 5, windowMs: 30 * MINUTE }, input.email)) return { ...rateLimited, values };

  const supabase = await getSupabaseServerClient();
  if (!supabase) return notConfigured;

  const acceptedAt = new Date().toISOString();
  // TODO(stage2): align metadata keys with handle_new_user() in supabase/migrations.
  const { data, error } = await supabase.auth.signUp({
    email: input.email,
    password: input.password,
    options: {
      emailRedirectTo: buildAuthCallbackUrl(getSiteUrl(), "/onboarding"),
      data: {
        preferred_name: input.firstName,
        birth_year: input.birthYear,
        country: input.country,
        locale: input.locale,
        age_confirmed: age.requiresParentalConsent ? ageConfirmed : true,
        terms_version: TERMS_VERSION,
        terms_accepted_at: acceptedAt,
        privacy_version: PRIVACY_VERSION,
        privacy_accepted_at: acceptedAt,
      },
    },
  });
  if (error) {
    const key = authErrorKey(error);
    if (key === "auth.errors.weakPassword") return { status: "error", fieldErrors: { password: key }, values };
    return { status: "error", message: key, values };
  }

  if (data.session) redirect("/onboarding"); // email confirmation disabled (local dev)
  (await cookies()).set(PENDING_EMAIL_COOKIE, input.email, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 3600, path: "/" });
  redirect("/verify-email");
}

export async function forgotPasswordAction(_prev: FormState, formData: FormData): Promise<FormState> {
  if (!(await isSameOrigin())) return crossSite;
  const values = formValues(formData, ["email"]);
  const parsed = forgotPasswordSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { status: "error", fieldErrors: fieldErrors(parsed.error), values };
  if (await isActionRateLimited("forgot-password", { limit: 5, windowMs: 30 * MINUTE }, parsed.data.email)) {
    return { ...rateLimited, values };
  }
  const supabase = await getSupabaseServerClient();
  if (!supabase) return notConfigured;

  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo: buildAuthCallbackUrl(getSiteUrl(), "/reset-password"),
  });
  // Don't reveal whether the address is registered; only surface rate limits.
  if (error) {
    const key = authErrorKey(error);
    if (key === "auth.errors.rateLimited" || key === "auth.errors.emailRateLimited") return { status: "error", message: key, values };
  }
  return { status: "success", message: "auth.forgot.sent", messageVars: { email: parsed.data.email } };
}

export async function resetPasswordAction(_prev: FormState, formData: FormData): Promise<FormState> {
  if (!(await isSameOrigin())) return crossSite;
  const parsed = resetPasswordSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { status: "error", fieldErrors: fieldErrors(parsed.error) };
  if (await isActionRateLimited("reset-password", { limit: 10, windowMs: 10 * MINUTE })) return rateLimited;

  const supabase = await getSupabaseServerClient();
  if (!supabase) return notConfigured;
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims) return { status: "error", message: "auth.errors.linkExpired" };

  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) {
    const key = authErrorKey(error);
    if (key === "auth.errors.weakPassword" || key === "auth.errors.samePassword") {
      return { status: "error", fieldErrors: { password: key } };
    }
    return { status: "error", message: key };
  }
  redirect("/overview");
}

export async function resendVerificationAction(_prev: FormState, formData: FormData): Promise<FormState> {
  if (!(await isSameOrigin())) return crossSite;
  const pending = (await cookies()).get(PENDING_EMAIL_COOKIE)?.value;
  const parsed = resendVerificationSchema.safeParse({ email: formData.get("email") ?? pending });
  if (!parsed.success) return { status: "error", message: "auth.errors.emailInvalid" };
  if (await isActionRateLimited("resend-verification", { limit: 3, windowMs: 10 * MINUTE }, parsed.data.email)) return rateLimited;

  const supabase = await getSupabaseServerClient();
  if (!supabase) return notConfigured;
  const { error } = await supabase.auth.resend({
    type: "signup",
    email: parsed.data.email,
    options: { emailRedirectTo: buildAuthCallbackUrl(getSiteUrl(), "/onboarding") },
  });
  if (error) {
    const key = authErrorKey(error);
    if (key === "auth.errors.rateLimited" || key === "auth.errors.emailRateLimited") return { status: "error", message: key };
  }
  return { status: "success", message: "auth.verify.resent" };
}

/** Starts Google / Apple sign-in (PKCE). The code verifier is stored in a cookie by @supabase/ssr. */
export async function oauthSignInAction(_prev: FormState, formData: FormData): Promise<FormState> {
  if (!(await isSameOrigin())) return crossSite;
  const provider = formData.get("provider");
  if (!isOAuthProvider(provider)) return { status: "error", message: "auth.errors.unknown" };
  const label = OAUTH_PROVIDER_CONFIG[provider].label;

  if (await isActionRateLimited("oauth", { limit: 20, windowMs: 10 * MINUTE })) return rateLimited;

  const settings = await getAuthSettings();
  if (settings.providers[provider] === "disabled") {
    return { status: "error", message: "auth.oauth.notConfigured", messageVars: { provider: label } };
  }
  const supabase = await getSupabaseServerClient();
  if (!supabase) return notConfigured;

  const config = OAUTH_PROVIDER_CONFIG[provider];
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider,
    options: {
      redirectTo: buildAuthCallbackUrl(getSiteUrl(), safeNextPath(formData.get("next"))),
      ...(config.scopes ? { scopes: config.scopes } : {}),
      ...(config.queryParams ? { queryParams: config.queryParams } : {}),
    },
  });
  if (error || !data.url) {
    if (isProviderDisabledError(error)) return { status: "error", message: "auth.oauth.notConfigured", messageVars: { provider: label } };
    return { status: "error", message: authErrorKey(error) };
  }
  redirect(data.url);
}

/** Development-only demo sign-in (fictional student from supabase/seed). */
export async function demoSignInAction(_prev: FormState, _formData: FormData): Promise<FormState> {
  if (!isDemoModeEnabled()) return { status: "error", message: "auth.errors.unknown" };
  const creds = getDemoCredentials();
  if (!creds) return { status: "error", message: "auth.signIn.demoUnavailable" };
  const supabase = await getSupabaseServerClient();
  if (!supabase) return notConfigured;
  const { error } = await supabase.auth.signInWithPassword(creds);
  if (error) return { status: "error", message: "auth.signIn.demoUnavailable" };
  redirect("/overview");
}
