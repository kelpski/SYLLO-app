/** AI usage counters (ai_usage, per local day) + server-side limit checks. */
import { checkUsage, usagePeriodKeys, type AiConfig, type UsageCheck, type UsageKind } from "@syllo/ai";
import type { SylloClient } from "@syllo/database";
import type { SubscriptionPlan } from "@syllo/types";
import { ApiError } from "../errors";

type DbKind = "chat_message" | "import_extraction" | "nl_parse" | "summary" | "flashcard_generation" | "quiz_generation" | "study_plan" | "embedding";

const DB_KINDS: Record<UsageKind, readonly DbKind[]> = {
  message: ["chat_message", "nl_parse"],
  import: ["import_extraction"],
  generation: ["flashcard_generation", "quiz_generation", "summary", "study_plan"],
};

export async function readUsageCounters(admin: SylloClient, userId: string, now: Date, timezone: string) {
  const { day, month, weekStart } = usagePeriodKeys(now, timezone);
  const monthStart = `${month}-01`;
  const from = weekStart < monthStart ? weekStart : monthStart;
  const { data } = await admin.from("ai_usage").select("usage_date, kind, request_count").eq("user_id", userId).gte("usage_date", from);
  const rows = data ?? [];
  const sum = (kinds: readonly DbKind[], since: string, onlyToday = false) =>
    rows.filter((r) => kinds.includes(r.kind as DbKind) && r.usage_date >= since && (!onlyToday || r.usage_date === day)).reduce((a, r) => a + r.request_count, 0);
  return {
    dailyMessages: sum(DB_KINDS.message, day, true),
    monthlyImports: sum(DB_KINDS.import, monthStart),
    dailyGenerations: sum(DB_KINDS.generation, day, true),
    weeklyGenerations: sum(DB_KINDS.generation, weekStart),
    day,
  };
}

/** Throws `rate_limited` / `subscription_required` when the plan's limit is reached. Limits come from billing/plans.ts `planLimits`. */
export async function enforceUsage(admin: SylloClient, userId: string, plan: SubscriptionPlan, kind: UsageKind, config: Pick<AiConfig, "limits">, now: Date, timezone: string): Promise<UsageCheck> {
  const counters = await readUsageCounters(admin, userId, now, timezone);
  const check = checkUsage(plan, counters, kind, config.limits);
  if (!check.allowed) {
    throw new ApiError(plan === "free" ? "subscription_required" : "rate_limited", "AI usage limit reached.", {
      details: { messageKey: check.messageKey, limit: check.limit, period: check.period },
    });
  }
  return check;
}

export async function recordUsage(admin: SylloClient, userId: string, kind: DbKind, now: Date, timezone: string, tokens: { inputTokens?: number; outputTokens?: number } = {}) {
  const { day } = usagePeriodKeys(now, timezone);
  await admin.rpc("increment_ai_usage", {
    p_user_id: userId,
    p_kind: kind,
    p_usage_date: day,
    p_requests: 1,
    p_input_tokens: tokens.inputTokens ?? 0,
    p_output_tokens: tokens.outputTokens ?? 0,
  });
}
