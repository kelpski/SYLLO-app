/**
 * AI usage limits (server-enforced) and token cost accounting. Limits come from AiConfig
 * (env-configurable), never hard-coded in product code.
 */
import type { SubscriptionPlan } from "@syllo/types";
import type { AiConfig, PlanAiLimits } from "./config";
import type { TokenUsage } from "./provider";
import { localDate, toDate, type InstantLike } from "./time";

export type UsageKind = "message" | "import" | "generation";

export interface UsageCounters {
  /** Assistant messages + NL parses in the current local day. */
  dailyMessages: number;
  /** Smart Imports in the current local month. */
  monthlyImports: number;
  /** Study generations in the current local day. */
  dailyGenerations: number;
  /** Study generations in the last 7 local days, today included (optional for older callers). */
  weeklyGenerations?: number;
}

export interface UsageCheck {
  kind: UsageKind;
  allowed: boolean;
  limit: number;
  used: number;
  /** Remaining AFTER this request would be counted (0 when not allowed). */
  remaining: number;
  period: "day" | "week" | "month";
  /** i18n key for the UI when not allowed (e.g. upgrade prompt). */
  messageKey: string | null;
}

const KIND_MAP: Record<UsageKind, { counter: keyof UsageCounters; limit: keyof PlanAiLimits; period: "day" | "month" }> = {
  message: { counter: "dailyMessages", limit: "dailyMessages", period: "day" },
  import: { counter: "monthlyImports", limit: "monthlyImports", period: "month" },
  generation: { counter: "dailyGenerations", limit: "dailyGenerations", period: "day" },
};

export function checkUsage(
  plan: SubscriptionPlan,
  counters: UsageCounters,
  kind: UsageKind,
  limits: AiConfig["limits"],
): UsageCheck {
  const map = KIND_MAP[kind];
  let limit = limits[plan][map.limit];
  let used = Math.max(0, counters[map.counter] ?? 0);
  let period: UsageCheck["period"] = map.period;
  // Study generations also have a rolling weekly cap; report whichever cap binds first.
  if (kind === "generation") {
    const weeklyLimit = limits[plan].weeklyGenerations;
    const weeklyUsed = Math.max(0, counters.weeklyGenerations ?? used);
    if (Number.isFinite(weeklyLimit) && weeklyLimit - weeklyUsed <= limit - used) {
      limit = weeklyLimit;
      used = weeklyUsed;
      period = "week";
    }
  }
  const allowed = used < limit;
  return {
    kind,
    allowed,
    limit,
    used,
    remaining: allowed ? limit - used - 1 : 0,
    period,
    messageKey: allowed ? null : plan === "free" ? `ai.usage.limitReached.free.${kind}` : `ai.usage.limitReached.pro.${kind}`,
  };
}

/** Keys of the counting periods in the student's time zone (reset at local midnight / month start). */
export function usagePeriodKeys(now: InstantLike, timezone: string): { day: string; month: string; weekStart: string } {
  const day = localDate(toDate(now), timezone);
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 6);
  return { day, month: day.slice(0, 7), weekStart: d.toISOString().slice(0, 10) };
}

export interface ModelPrice {
  /** USD per 1M tokens. */
  inputPerMTok: number;
  cachedInputPerMTok?: number;
  outputPerMTok: number;
}

export interface TokenCostRecord {
  model: string;
  kind: UsageKind;
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  totalTokens: number;
  /** null when no price is configured for the model (prices are configuration, not code). */
  estimatedCostUsd: number | null;
}

export function tokenCost(
  usage: TokenUsage,
  model: string,
  kind: UsageKind,
  prices: Readonly<Record<string, ModelPrice>> = {},
): TokenCostRecord {
  const price = prices[model];
  let estimatedCostUsd: number | null = null;
  if (price) {
    const cached = Math.min(usage.cachedInputTokens, usage.inputTokens);
    const uncached = usage.inputTokens - cached;
    const cost =
      (uncached * price.inputPerMTok + cached * (price.cachedInputPerMTok ?? price.inputPerMTok) + usage.outputTokens * price.outputPerMTok) /
      1_000_000;
    estimatedCostUsd = Math.round(cost * 1_000_000) / 1_000_000;
  }
  return { model, kind, ...usage, estimatedCostUsd };
}

/** Parses `AI_MODEL_PRICES` JSON env (e.g. {"gpt-6-luna":{"inputPerMTok":0.1,"outputPerMTok":0.5}}). */
export function parseModelPrices(raw: string | undefined | null): Record<string, ModelPrice> {
  if (!raw) return {};
  try {
    const obj = JSON.parse(raw) as Record<string, Partial<ModelPrice>>;
    const out: Record<string, ModelPrice> = {};
    for (const [model, p] of Object.entries(obj)) {
      if (typeof p?.inputPerMTok === "number" && typeof p.outputPerMTok === "number") {
        out[model] = {
          inputPerMTok: p.inputPerMTok,
          outputPerMTok: p.outputPerMTok,
          ...(typeof p.cachedInputPerMTok === "number" ? { cachedInputPerMTok: p.cachedInputPerMTok } : {}),
        };
      }
    }
    return out;
  } catch {
    return {};
  }
}
