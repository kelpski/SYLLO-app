/**
 * Profile access for routing (onboarding gate) and greetings.
 *
 * TODO(stage2): replace `ProfileRow` with `Tables<"profiles">` from `@syllo/database` and use
 * its repository; confirm column names with the migration.
 */
import Storage from "expo-sqlite/kv-store";

import { requireSupabase } from "../supabase";

export interface ProfileRow {
  id: string;
  preferred_name: string | null;
  birth_year: number | null;
  locale: string | null;
  timezone: string | null;
  theme: string | null;
  onboarding_completed_at: string | null;
  terms_accepted_at: string | null;
  is_demo: boolean | null;
}

const onboardedKey = (userId: string) => `syllo.onboarded.${userId}`;

export async function fetchProfile(userId: string): Promise<ProfileRow | null> {
  const { data, error } = await requireSupabase().from("profiles").select("*").eq("id", userId).maybeSingle();
  if (error) throw error;
  const row = (data as ProfileRow | null) ?? null;
  await Storage.setItemAsync(onboardedKey(userId), row?.onboarding_completed_at ? "1" : "0");
  return row;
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
  consentAcceptedAt: string | null;
}

export async function completeOnboarding(userId: string, input: CompleteOnboardingInput): Promise<ProfileRow> {
  const patch: Record<string, unknown> = {
    id: userId,
    preferred_name: input.preferredName.trim(),
    locale: input.locale,
    timezone: input.timezone,
    theme: input.theme,
    onboarding_completed_at: new Date().toISOString(),
  };
  if (input.birthYear != null) patch.birth_year = input.birthYear;
  if (input.consentAcceptedAt) {
    patch.terms_accepted_at = input.consentAcceptedAt;
    patch.privacy_accepted_at = input.consentAcceptedAt;
  }
  const { data, error } = await requireSupabase().from("profiles").upsert(patch).select("*").single();
  if (error) throw error;
  await Storage.setItemAsync(onboardedKey(userId), "1");
  return data as ProfileRow;
}

export async function clearCachedProfile(userId: string): Promise<void> {
  await Storage.removeItemAsync(onboardedKey(userId));
}
