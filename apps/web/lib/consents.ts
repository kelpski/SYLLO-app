import "server-only";

import type { CurrentUser } from "./auth/session";
import { getSupabaseServerClient } from "./supabase/server";

/**
 * Records the Terms / Privacy acceptance given at sign-up (stored in user metadata until the
 * student has a session) in the append-only consent_records ledger. Idempotent.
 */
export async function ensureSignupConsents(user: CurrentUser): Promise<void> {
  const supabase = await getSupabaseServerClient();
  if (!supabase) return;
  const meta = (user.claims.user_metadata ?? {}) as Record<string, unknown>;
  const wanted = [
    { consent_type: "terms_of_service" as const, version: meta.terms_version },
    { consent_type: "privacy_policy" as const, version: meta.privacy_version },
  ].filter((w): w is { consent_type: "terms_of_service" | "privacy_policy"; version: string } => typeof w.version === "string" && w.version.length > 0);
  if (!wanted.length) return;
  const { data, error } = await supabase.from("consent_records").select("consent_type, policy_version").in("consent_type", wanted.map((w) => w.consent_type));
  if (error) return; // table missing in a fresh dev DB — never block onboarding
  const have = new Set((data ?? []).map((r) => `${r.consent_type}:${r.policy_version}`));
  const missing = wanted.filter((w) => !have.has(`${w.consent_type}:${w.version}`));
  if (!missing.length) return;
  await supabase.from("consent_records").insert(missing.map((m) => ({ consent_type: m.consent_type, granted: true, policy_version: m.version.slice(0, 40), source: "web" })));
}
