/**
 * AI configuration. Always read explicitly through `loadAiConfig(env)` so that the
 * configuration source is visible and testable (no hidden `process.env` reads).
 */
import type { SubscriptionPlan } from "@syllo/types";

export type EnvLike = Readonly<Record<string, string | undefined>>;

export interface PlanAiLimits {
  /** Assistant messages + natural-language task parses per local day. */
  dailyMessages: number;
  /** Smart Import extractions per calendar month. */
  monthlyImports: number;
  /** Study material generations (flashcards, quizzes, summaries, revision plans) per day. */
  dailyGenerations: number;
  /** Study generations per rolling 7 local days (Free: one try a week). */
  weeklyGenerations: number;
}

export interface AiConfig {
  apiKey: string | null;
  /** Optional custom base URL (e.g. EU data-residency endpoint or proxy). */
  baseUrl: string | null;
  textModel: string;
  visionModel: string;
  embeddingModel: string;
  requestTimeoutMs: number;
  maxRetries: number;
  maxToolIterations: number;
  maxOutputTokens: number;
  /**
   * Reasoning effort for reasoning-capable models (the default gpt-6-luna is one; it accepts none, low, medium, high, xhigh, max). `null`
   * (env value `none`) omits the parameter for models that do not support it.
   */
  reasoningEffort: ReasoningEffort | null;
  limits: Record<SubscriptionPlan, PlanAiLimits>;
}

export type ReasoningEffort = "none" | "low" | "medium" | "high" | "xhigh" | "max";
const REASONING_EFFORTS: readonly ReasoningEffort[] = ["none", "low", "medium", "high", "xhigh", "max"];

export const AI_DEFAULTS = {
  textModel: "gpt-6-luna",
  visionModel: "gpt-6-luna",
  embeddingModel: "text-embedding-3-small",
  requestTimeoutMs: 45_000,
  maxRetries: 2,
  maxToolIterations: 6,
  maxOutputTokens: 4_000,
  reasoningEffort: "low" as ReasoningEffort,
  limits: {
    free: { dailyMessages: 10, monthlyImports: 10, dailyGenerations: 1, weeklyGenerations: 1 },
    pro: { dailyMessages: 150, monthlyImports: 1000, dailyGenerations: 40, weeklyGenerations: 280 },
  },
} as const;

function str(env: EnvLike, key: string): string | null {
  const v = env[key]?.trim();
  return v ? v : null;
}

function int(env: EnvLike, key: string, fallback: number, min = 0): number {
  const raw = str(env, key);
  if (raw === null) return fallback;
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n) || n < min) return fallback;
  return n;
}

function reasoning(raw: string | null): ReasoningEffort | null {
  if (raw === null) return AI_DEFAULTS.reasoningEffort;
  if (raw === "none") return null;
  return (REASONING_EFFORTS as readonly string[]).includes(raw) ? (raw as ReasoningEffort) : AI_DEFAULTS.reasoningEffort;
}

export function loadAiConfig(env: EnvLike): AiConfig {
  return {
    apiKey: str(env, "OPENAI_API_KEY"),
    baseUrl: str(env, "OPENAI_BASE_URL"),
    textModel: str(env, "OPENAI_TEXT_MODEL") ?? AI_DEFAULTS.textModel,
    visionModel: str(env, "OPENAI_VISION_MODEL") ?? AI_DEFAULTS.visionModel,
    embeddingModel: str(env, "OPENAI_EMBEDDING_MODEL") ?? AI_DEFAULTS.embeddingModel,
    requestTimeoutMs: int(env, "AI_REQUEST_TIMEOUT_MS", AI_DEFAULTS.requestTimeoutMs, 1_000),
    maxRetries: int(env, "AI_MAX_RETRIES", AI_DEFAULTS.maxRetries, 0),
    maxToolIterations: int(env, "AI_MAX_TOOL_ITERATIONS", AI_DEFAULTS.maxToolIterations, 1),
    maxOutputTokens: int(env, "AI_MAX_OUTPUT_TOKENS", AI_DEFAULTS.maxOutputTokens, 256),
    reasoningEffort: reasoning(str(env, "OPENAI_REASONING_EFFORT")),
    limits: {
      free: {
        dailyMessages: int(env, "AI_FREE_DAILY_MESSAGES", AI_DEFAULTS.limits.free.dailyMessages),
        monthlyImports: int(env, "AI_FREE_MONTHLY_IMPORTS", AI_DEFAULTS.limits.free.monthlyImports),
        dailyGenerations: int(env, "AI_FREE_DAILY_GENERATIONS", AI_DEFAULTS.limits.free.dailyGenerations),
        weeklyGenerations: int(env, "AI_FREE_WEEKLY_GENERATIONS", AI_DEFAULTS.limits.free.weeklyGenerations),
      },
      pro: {
        dailyMessages: int(env, "AI_PRO_DAILY_MESSAGES", AI_DEFAULTS.limits.pro.dailyMessages),
        monthlyImports: int(env, "AI_PRO_MONTHLY_IMPORTS", AI_DEFAULTS.limits.pro.monthlyImports),
        dailyGenerations: int(env, "AI_PRO_DAILY_GENERATIONS", AI_DEFAULTS.limits.pro.dailyGenerations),
        weeklyGenerations: int(env, "AI_PRO_WEEKLY_GENERATIONS", AI_DEFAULTS.limits.pro.weeklyGenerations),
      },
    },
  };
}

export function isAiConfigured(config: Pick<AiConfig, "apiKey">): config is AiConfig & { apiKey: string } {
  return typeof config.apiKey === "string" && config.apiKey.length > 0;
}
