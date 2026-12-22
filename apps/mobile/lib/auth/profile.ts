/**
 * Profile access for routing (onboarding gate) and greetings.
 *
 * Matches `supabase/migrations/0002_accounts_subjects.sql`: `profiles` (PK `user_id`, created by
 * the `handle_new_user` trigger from sign-up metadata), `user_preferences.theme`, and the
 * append-only `consent_records` ledger.
 * TODO(stage2): replace the local row interfaces with `Tables<"profiles">` etc. from
 * `@syllo/database` and use its repositories.
 */
import Storage from "expo-sqlite/kv-store";

import { requireSupabase } from "../supabase";

export interface ProfileRow {
  user_id: string;
  preferred_name: string | null;
  birth_year: number | null;
  locale: "en" | "lv";
  timezone: string;
  onboarding_completed_at: string | null;
  is_demo: boolean;
  version: number;
}

export interface ProfileState {
  profile: ProfileRow | null;
  /** Latest `terms_of_service` + `privacy_policy` consent records are both granted. */
  hasAcceptedTerms: boolean;
}

/** Consent document versions. TODO(stage2): from `@syllo/auth` config (shared with web). */
export const TERMS_VERSION = "2026-12";
export const PRIVACY_VERSION = "2026-12";

const onboardedKey = (userId: string) => `syllo.onboarded.${userId}`;
const PROFILE_COLUMNS = "user_id, preferred_name, birth_year, locale, timezone, onboarding_completed_at, is_demo, version";

async function latestConsentGranted(userId: string): Promise<boolean> {
  const { data, error } = await requireSupabase()
    .from("consent_records")
    .select("consent_type, granted, created_at")
    .eq("user_id", userId)
    .in("consent_type", ["terms_of_service", "privacy_policy"])
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) throw error;
  const latest = new Map<string, boolean>();
  for (const r of (data ?? []) as { consent_type: string; granted: boolean }[]) {
    if (!latest.has(r.consent_type)) latest.set(r.consent_type, r.granted);
  }
  return latest.get("terms_of_service") === true && latest.get("privacy_policy") === true;
}

export async function fetchProfile(userId: string): Promise<ProfileState> {
  const [{ data, error }, hasAcceptedTerms] = await Promise.all([
    requireSupabase().from("profiles").select(PROFILE_COLUMNS).eq("user_id", userId).maybeSingle(),
    latestConsentGranted(userId),
  ]);
  if (error) throw error;
  const profile = (data as ProfileRow | null) ?? null;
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

export interface CompleteOnboardingInput {
  preferredName: string;
  birthYear: number | null;
  locale: "en" | "lv";
  timezone: string;
  theme: "system" | "light" | "dark";
  /** Record Terms + Privacy consent (accepted on this screen, or at email sign-up). */
  recordConsent: boolean;
}

export async function completeOnboarding(userId: string, input: CompleteOnboardingInput): Promise<ProfileState> {
  const supabase = requireSupabase();
  if (input.recordConsent) {
    const { error } = await supabase.from("consent_records").insert([
      { user_id: userId, consent_type: "terms_of_service", granted: true, policy_version: TERMS_VERSION, source: "mobile" },
      { user_id: userId, consent_type: "privacy_policy", granted: true, policy_version: PRIVACY_VERSION, source: "mobile" },
    ]);
    if (error) throw error;
  }
  const { error: prefError } = await supabase.from("user_preferences").update({ theme: input.theme }).eq("user_id", userId);
  if (prefError) throw prefError;

  const patch: Record<string, unknown> = {
    preferred_name: input.preferredName.trim(),
    locale: input.locale,
    timezone: input.timezone,
    onboarding_completed_at: new Date().toISOString(),
  };
  if (input.birthYear != null) patch.birth_year = input.birthYear;
  const { data, error } = await supabase.from("profiles").update(patch).eq("user_id", userId).select(PROFILE_COLUMNS).single();
  if (error) throw error;
  await Storage.setItemAsync(onboardedKey(userId), "1");
  return { profile: data as ProfileRow, hasAcceptedTerms: true };
}

export async function clearCachedProfile(userId: string): Promise<void> {
  await Storage.removeItemAsync(onboardedKey(userId));
}
