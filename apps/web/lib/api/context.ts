import "server-only";

import { createAiProvider, loadAiConfig, type AiConfig, type AiProvider } from "@syllo/ai";
import { ApiError, type AuthenticatedUser } from "@syllo/api";
import { getEntitlements, planLimits } from "@syllo/api/server";
import type { SylloClient } from "@syllo/database";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

export interface StudentContext {
  timezone: string;
  locale: "lv" | "en";
  firstName: string | null;
  plan: "free" | "pro";
}

export async function loadStudentContext(supabase: SylloClient, user: AuthenticatedUser): Promise<StudentContext> {
  const [profile, entitlements] = await Promise.all([
    supabase.from("profiles").select("timezone, locale, preferred_name").eq("user_id", user.id).maybeSingle(),
    getEntitlements(supabase, user.id),
  ]);
  return {
    timezone: profile.data?.timezone || "Europe/Riga",
    locale: profile.data?.locale === "en" ? "en" : "lv",
    firstName: profile.data?.preferred_name?.split(/\s+/)[0] ?? null,
    plan: entitlements.plan,
  };
}

/** AI provider or null when OPENAI_API_KEY (etc.) is not configured. */
export function getAi(): { config: AiConfig; provider: AiProvider | null } {
  // Usage limits always come from the plan config (billing/plans.ts).
  const config = { ...loadAiConfig(process.env), limits: planLimits(process.env) };
  return { config, provider: createAiProvider(config) };
}

export function requireAi(): { config: AiConfig; provider: AiProvider } {
  const { config, provider } = getAi();
  if (!provider) throw new ApiError("requires_configuration", "AI is not configured on this server.", { details: { reason: "ai_not_configured", messageKey: "ai.states.notConfigured" } });
  return { config, provider };
}

/** Service-role client for server-only tables; `requires_configuration` without the key. */
export function requireAdmin(feature = "This feature"): SylloClient {
  const admin = getSupabaseAdminClient();
  if (!admin) throw new ApiError("requires_configuration", `${feature} needs SUPABASE_SERVICE_ROLE_KEY on the server.`, { details: { reason: "service_role_missing" } });
  return admin;
}
