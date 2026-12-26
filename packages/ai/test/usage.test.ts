import { describe, expect, it } from "vitest";
import { AI_DEFAULTS, isAiConfigured, loadAiConfig } from "../src/config";
import { checkUsage, parseModelPrices, tokenCost, usagePeriodKeys } from "../src/usage";
import { backoffDelay, withRetry } from "../src/retry";
import { AiProviderError } from "../src/errors";

describe("config", () => {
  it("reads env explicitly with defaults", () => {
    const c = loadAiConfig({ AI_FREE_DAILY_MESSAGES: "3", OPENAI_TEXT_MODEL: " gpt-x ", AI_PRO_MONTHLY_IMPORTS: "bad", OPENAI_REASONING_EFFORT: "none" });
    expect(c.apiKey).toBeNull();
    expect(isAiConfigured(c)).toBe(false);
    expect(c.textModel).toBe("gpt-x");
    expect(c.limits.free.dailyMessages).toBe(3);
    expect(c.limits.pro.monthlyImports).toBe(AI_DEFAULTS.limits.pro.monthlyImports);
    expect(c.reasoningEffort).toBeNull();
    expect(loadAiConfig({}).reasoningEffort).toBe("low");
  });
});

describe("checkUsage", () => {
  const limits = loadAiConfig({ AI_FREE_DAILY_MESSAGES: "2", AI_FREE_MONTHLY_IMPORTS: "1" }).limits;
  it("allows until the limit then blocks with an upgrade key", () => {
    expect(checkUsage("free", { dailyMessages: 0, monthlyImports: 0, dailyGenerations: 0 }, "message", limits)).toMatchObject({ allowed: true, remaining: 1, limit: 2 });
    expect(checkUsage("free", { dailyMessages: 1, monthlyImports: 0, dailyGenerations: 0 }, "message", limits)).toMatchObject({ allowed: true, remaining: 0 });
    expect(checkUsage("free", { dailyMessages: 2, monthlyImports: 0, dailyGenerations: 0 }, "message", limits)).toMatchObject({
      allowed: false,
      remaining: 0,
      messageKey: "ai.usage.limitReached.free.message",
    });
    expect(checkUsage("free", { dailyMessages: 0, monthlyImports: 1, dailyGenerations: 0 }, "import", limits)).toMatchObject({ allowed: false, period: "month" });
    expect(checkUsage("pro", { dailyMessages: 2, monthlyImports: 1, dailyGenerations: 0 }, "message", limits).allowed).toBe(true);
  });

  it("uses local day/month keys", () => {
    expect(usagePeriodKeys("2026-12-31T22:30:00Z", "Europe/Riga")).toEqual({ day: "2027-01-01", month: "2027-01", weekStart: "2026-12-26" });
  });

  it("gives Free one study-help try per rolling week and Premium a daily allowance", () => {
    const l = loadAiConfig({}).limits;
    const c = (daily: number, weekly: number) => ({ dailyMessages: 0, monthlyImports: 0, dailyGenerations: daily, weeklyGenerations: weekly });
    expect(checkUsage("free", c(0, 0), "generation", l)).toMatchObject({ allowed: true, limit: 1, period: "week" });
    // Used yesterday: still blocked today, because the cap is per 7 days.
    expect(checkUsage("free", c(0, 1), "generation", l)).toMatchObject({ allowed: false, period: "week", messageKey: "ai.usage.limitReached.free.generation" });
    expect(checkUsage("pro", c(5, 30), "generation", l)).toMatchObject({ allowed: true, limit: 40, period: "day" });
    expect(checkUsage("pro", c(40, 40), "generation", l)).toMatchObject({ allowed: false, period: "day" });
  });

  it("uses the new plan defaults", () => {
    expect(AI_DEFAULTS.limits.free).toMatchObject({ dailyMessages: 10, monthlyImports: 10, weeklyGenerations: 1 });
    expect(AI_DEFAULTS.limits.pro).toMatchObject({ dailyMessages: 150, monthlyImports: 1000 });
  });
});

describe("token cost", () => {
  it("computes cost only with configured prices", () => {
    const usage = { inputTokens: 1_000_000, cachedInputTokens: 500_000, outputTokens: 100_000, totalTokens: 1_100_000 };
    expect(tokenCost(usage, "m", "message").estimatedCostUsd).toBeNull();
    const prices = parseModelPrices('{"m":{"inputPerMTok":1,"cachedInputPerMTok":0.1,"outputPerMTok":10},"bad":{}}');
    expect(Object.keys(prices)).toEqual(["m"]);
    expect(tokenCost(usage, "m", "message", prices).estimatedCostUsd).toBeCloseTo(0.5 + 0.05 + 1, 6);
    expect(parseModelPrices("{oops")).toEqual({});
  });
});

describe("retry", () => {
  it("backs off exponentially with jitter and honours retry-after", () => {
    expect(backoffDelay(0, { maxRetries: 3, random: () => 0 })).toBe(200);
    expect(backoffDelay(2, { maxRetries: 3, random: () => 1 })).toBe(1600);
    expect(backoffDelay(0, { maxRetries: 3, random: () => 0 }, 3000)).toBe(3000);
  });
  it("only retries retryable errors", async () => {
    let n = 0;
    await expect(
      withRetry(async () => {
        n++;
        throw new AiProviderError("x", { code: "invalid_request", retryable: false });
      }, { maxRetries: 3, sleep: async () => {} }),
    ).rejects.toThrow();
    expect(n).toBe(1);
  });
});
