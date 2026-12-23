/**
 * Profile access for routing (onboarding gate) and greetings, via `@syllo/database`.
 * Consent is the append-only `consent_records` ledger (same rows as the web app).
 */
import { updateProfile, type ProfileRow, type SylloClient } from "@syllo/database";
import Storage from "expo-sqlite/kv-store";

import { requireSupabase } from "../supabase";

export type { ProfileRow };

export interface ProfileState {
  profile: ProfileRow | null;
  /** Latest `terms_of_service` + `privacy_policy` consent records are both granted. */
  hasAcceptedTerms: boolean;
}

/** Consent document versions (kept in step with the web sign-up form). */
export const TERMS_VERSION = "2026-12";
export const PRIVACY_VERSION = "2026-12";

const onboardedKey = (userId: string) => `syllo.onboarded.${userId}`;

async function latestConsentGranted(db: SylloClient): Promise<boolean> {
  const { data, error } = await db
    .from("consent_records")
    .select("consent_type, granted, created_at")
    .in("consent_type", ["terms_of_service", "privacy_policy"])
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) throw error;
  const latest = new Map<string, boolean>();
  for (const r of data ?? []) if (!latest.has(r.consent_type)) latest.set(r.consent_type, r.granted);
  return latest.get("terms_of_service") === true && latest.get("privacy_policy") === true;
}

export async function fetchProfile(userId: string): Promise<ProfileState> {
  const db = requireSupabase();
  const [{ data, error }, hasAcceptedTerms] = await Promise.all([
    db.from("profiles").select("*").eq("user_id", userId).maybeSingle(),
    latestConsentGranted(db),
  ]);
  if (error) throw error;
  const profile = data ?? null;
  await Storage.setItemAsync(onboardedKey(userId), profile?.onboarding_completed_at ? "1" : "0");
  return { profile, hasAcceptedTerms };
}

/** Last known onboarding state (used offline so onboarded students aren't sent back to onboarding). */
export function cachedOnboarded(userId: string): boolean | null {
  try {
    const v = Storage.getItemSync(onboardedKey(userId));
    return v === "1" ? true : v === "0" ? false : null;
  } catch {
    return null;
  }
}

export async function markOnboarded(userId: string): Promise<void> {
  await Storage.setItemAsync(onboardedKey(userId), "1");
}

/** Records Terms + Privacy acceptance (given on the sign-up form or in onboarding). */
export async function recordTermsConsent(db: SylloClient, source: "mobile" | "onboarding" = "mobile"): Promise<void> {
  const { error } = await db.from("consent_records").insert([
    { consent_type: "terms_of_service", granted: true, policy_version: TERMS_VERSION, source },
    { consent_type: "privacy_policy", granted: true, policy_version: PRIVACY_VERSION, source },
  ]);
  if (error) throw error;
}

export async function setOnboardingStep(db: SylloClient, step: number): Promise<ProfileRow> {
  return updateProfile(db, { onboarding_step: step });
}

export async function clearCachedProfile(userId: string): Promise<void> {
  await Storage.removeItemAsync(onboardedKey(userId));
}
