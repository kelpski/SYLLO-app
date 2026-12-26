import "server-only";

import {
  AiProviderError,
  AiUnavailableError,
  checkUsage,
  createAiProvider,
  loadAiConfig,
  usagePeriodKeys,
  type AiConfig,
  type AiProvider,
  type TokenUsage,
  type UsageKind,
} from "@syllo/ai";
import { ApiError, type AuthenticatedUser } from "@syllo/api";
import { getEntitlements, planLimits, requireEntitlement, type Entitlement } from "@syllo/api/server";
import type { Enums, SylloClient } from "@syllo/database";
import { logger } from "@/lib/api/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { errorMessage } from "@syllo/utils";

export type AiUsageKindDb = Enums<"ai_usage_kind">;

/** Which daily counter each stored usage kind belongs to (see @syllo/ai usage.ts). */
const COUNTER_KINDS: Record<UsageKind, AiUsageKindDb[]> = {
  message: ["chat_message", "nl_parse"],
  import: ["import_extraction"],
  generation: ["summary", "flashcard_generation", "quiz_generation", "study_plan"],
};

export interface AiContext {
  provider: AiProvider;
  config: AiConfig;
  locale: "en" | "lv";
  timezone: string;
  now: Date;
  gradeLabel: string | null;
  /** Counts the request (and its tokens) against the student's quota. */
  record: (usage: TokenUsage) => Promise<void>;
  remaining: number;
}

/**
 * Prepares an AI call for the signed-in student:
 * 1. AI must be configured (else `requires_configuration`, the UI shows an honest state);
 * 2. usage limits need the service-role client (the counter is server-written only);
 * 3. the plan's daily limit is checked with `checkUsage` before calling the model.
 */
export async function prepareAi(
  ctx: { user: AuthenticatedUser; supabase: SylloClient },
  options: { counter: UsageKind; kind: AiUsageKindDb; locale?: "en" | "lv"; entitlement?: Entitlement },
): Promise<AiContext> {
  // Pro features are enforced before any model call (never trust the client).
  if (options.entitlement) await requireEntitlement(ctx, options.entitlement);
  const config = loadAiConfig(process.env);
  const provider = createAiProvider(config);
  if (!provider) {
    throw new ApiError("requires_configuration", "AI is not configured on this server.", { details: { reason: "ai_not_configured", messageKey: "ai.states.notConfigured" } });
  }
  const admin = getSupabaseAdminClient();
  if (!admin) {
    throw new ApiError("requires_configuration", "AI usage limits need SUPABASE_SERVICE_ROLE_KEY.", { details: { reason: "usage_not_configured", messageKey: "ai.states.notConfigured" } });
  }

  const [profile, entitlements] = await Promise.all([
    ctx.supabase.from("profiles").select("timezone, locale, grade_level").eq("user_id", ctx.user.id).maybeSingle(),
    getEntitlements(ctx.supabase, ctx.user.id),
  ]);
  const timezone = profile.data?.timezone || "Europe/Riga";
  const locale = options.locale ?? (profile.data?.locale === "en" ? "en" : "lv");
  const plan = entitlements.plan;
  const now = new Date();
  const { day, month, weekStart } = usagePeriodKeys(now, timezone);

  const kinds = COUNTER_KINDS[options.counter];
  let query = ctx.supabase.from("ai_usage").select("kind, request_count, usage_date").eq("user_id", ctx.user.id).in("kind", kinds);
  query =
    options.counter === "import" ? query.gte("usage_date", `${month}-01`) : options.counter === "generation" ? query.gte("usage_date", weekStart) : query.eq("usage_date", day);
  const { data: rows } = await query;
  const total = (filter: (r: { usage_date: string }) => boolean) => (rows ?? []).filter(filter).reduce((s, r) => s + r.request_count, 0);
  const used = total((r) => options.counter !== "generation" || r.usage_date === day);
  const counters = { dailyMessages: 0, monthlyImports: 0, dailyGenerations: 0, weeklyGenerations: 0 };
  if (options.counter === "message") counters.dailyMessages = used;
  else if (options.counter === "import") counters.monthlyImports = used;
  else {
    counters.dailyGenerations = used;
    counters.weeklyGenerations = total(() => true);
  }

  // Limits come from the plan config (billing/plans.ts), the same source as /billing/status.
  const check = checkUsage(plan, counters, options.counter, planLimits(process.env));
  if (!check.allowed) {
    throw new ApiError(plan === "free" ? "subscription_required" : "rate_limited", "AI usage limit reached.", {
      details: { reason: "usage_limit", messageKey: plan === "free" ? "ai.states.limitReachedPro" : "ai.states.limitReached", limit: check.limit, period: check.period },
    });
  }

  return {
    provider,
    config,
    locale,
    timezone,
    now,
    gradeLabel: profile.data?.grade_level ? String(profile.data.grade_level) : null,
    remaining: check.remaining,
    record: async (usage) => {
      const { error } = await admin.rpc("increment_ai_usage", {
        p_user_id: ctx.user.id,
        p_kind: options.kind,
        p_usage_date: day,
        p_requests: 1,
        p_input_tokens: usage.inputTokens,
        p_output_tokens: usage.outputTokens,
      });
      if (error) throw new Error(`increment_ai_usage: ${error.message}`);
    },
  };
}

/**
 * Counts a finished AI request. The student already has the result, so a failure here is logged
 * (and reported to monitoring) instead of failing the request — but never silently dropped.
 */
export async function recordAiUsage(ai: AiContext, usage: TokenUsage, kind: AiUsageKindDb): Promise<void> {
  try {
    await ai.record(usage);
  } catch (error) {
    logger.error("ai.usage.record_failed", { kind, error: errorMessage(error) });
  }
}

/** Maps provider failures to stable API errors with an i18n key for the UI. */
export function toApiError(error: unknown): unknown {
  if (error instanceof ApiError) return error;
  if (error instanceof AiUnavailableError) {
    return new ApiError("requires_configuration", error.message, { details: { reason: "ai_not_configured", messageKey: "ai.states.notConfigured" } });
  }
  if (error instanceof AiProviderError) {
    const code = error.code === "rate_limited" ? "rate_limited" : error.code === "invalid_request" ? "validation_failed" : "unavailable";
    return new ApiError(code, "The AI provider could not complete the request.", { details: { reason: error.code, messageKey: code === "unavailable" ? "ai.states.unavailable" : "ai.states.error" } });
  }
  return error;
}

/** Runs an AI step: prepare → call → record usage, mapping failures. */
export async function withAi<T>(
  ctx: { user: AuthenticatedUser; supabase: SylloClient },
  options: { counter: UsageKind; kind: AiUsageKindDb; locale?: "en" | "lv"; entitlement?: Entitlement },
  run: (ai: AiContext) => Promise<{ result: T; usage: TokenUsage }>,
): Promise<T> {
  const ai = await prepareAi(ctx, options);
  try {
    const { result, usage } = await run(ai);
    await recordAiUsage(ai, usage, options.kind);
    return result;
  } catch (error) {
    throw toApiError(error);
  }
}
