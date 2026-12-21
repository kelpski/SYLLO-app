import { APIConnectionTimeoutError, InternalServerError, RateLimitError, AuthenticationError } from "openai";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { loadAiConfig } from "../src/config";
import { AiProviderError, AiUnavailableError } from "../src/errors";
import { mapOpenAiError, mapResponseStream, OpenAiProvider, toResponsesInput, type OpenAiClientLike } from "../src/openai";
import type { ProviderStreamEvent } from "../src/provider";
import { createAiProvider, getAiStatus } from "../src/index";

const config = loadAiConfig({ OPENAI_API_KEY: "sk-test", AI_MAX_RETRIES: "2" });

async function collect(it: AsyncIterable<ProviderStreamEvent>) {
  const out: ProviderStreamEvent[] = [];
  for await (const e of it) out.push(e);
  return out;
}

async function* events(list: unknown[]) {
  for (const e of list) yield e as never;
}

const completed = (output: unknown[] = []) => ({
  type: "response.completed",
  response: { model: "gpt-5-mini", output, usage: { input_tokens: 10, output_tokens: 4, total_tokens: 14, input_tokens_details: { cached_tokens: 2 } } },
});

describe("OpenAiProvider", () => {
  it("refuses to construct without a key (no fake responses)", () => {
    expect(() => new OpenAiProvider({ config: loadAiConfig({}) })).toThrow(AiUnavailableError);
    expect(createAiProvider(loadAiConfig({}))).toBeNull();
    expect(getAiStatus(loadAiConfig({}))).toMatchObject({ available: false, messageKey: "ai.errors.notConfigured" });
    expect(getAiStatus(config)).toMatchObject({ available: true });
  });

  it("maps stream events to provider events", async () => {
    const out = await collect(
      mapResponseStream(
        events([
          { type: "response.output_text.delta", delta: "Sve" },
          { type: "response.output_text.delta", delta: "iks" },
          { type: "response.output_item.done", item: { type: "function_call", call_id: "c1", name: "getTasks", arguments: "{}" } },
          completed([{ type: "function_call", call_id: "c1", name: "getTasks", arguments: "{}" }]),
        ]),
        "gpt-5-mini",
      ),
    );
    expect(out.map((e) => e.type)).toEqual(["text_delta", "text_delta", "tool_call", "done"]);
    const done = out.at(-1)!;
    expect(done).toMatchObject({ finishReason: "tool_calls", usage: { inputTokens: 10, outputTokens: 4, cachedInputTokens: 2, totalTokens: 14 } });
  });

  it("maps incomplete and failed streams", async () => {
    const inc = await collect(mapResponseStream(events([{ type: "response.incomplete", response: { output: [], incomplete_details: { reason: "max_output_tokens" } } }]), "m"));
    expect(inc[0]).toMatchObject({ type: "done", finishReason: "length" });
    const failed = await collect(mapResponseStream(events([{ type: "response.failed", response: { error: { message: "boom" } } }]), "m"));
    expect(failed[0]).toMatchObject({ type: "error" });
    const cut = await collect(mapResponseStream(events([{ type: "response.output_text.delta", delta: "x" }]), "m"));
    expect(cut.at(-1)).toMatchObject({ type: "error" });
  });

  it("converts chat history to Responses input items", () => {
    const { instructions, input } = toResponsesInput([
      { role: "system", content: "SYS" },
      { role: "user", content: [{ type: "text", text: "hi" }, { type: "image", base64: "AAA", mimeType: "image/jpeg" }] },
      { role: "assistant", content: "", toolCalls: [{ id: "c1", name: "getTasks", arguments: "{}" }] },
      { role: "tool", toolCallId: "c1", name: "getTasks", content: "{\"ok\":true}" },
      { role: "system", content: "late note" },
    ]);
    expect(instructions).toBe("SYS");
    expect(input).toEqual([
      { role: "user", content: [{ type: "input_text", text: "hi" }, { type: "input_image", image_url: "data:image/jpeg;base64,AAA", detail: "high" }] },
      { type: "function_call", call_id: "c1", name: "getTasks", arguments: "{}" },
      { type: "function_call_output", call_id: "c1", output: "{\"ok\":true}" },
      { role: "developer", content: "late note" },
    ]);
  });

  it("classifies SDK errors as retryable or not", () => {
    const h = new Headers({ "retry-after": "2" });
    const rl = mapOpenAiError(new RateLimitError(429, { message: "slow down" }, "slow down", h));
    expect(rl).toMatchObject({ code: "rate_limited", retryable: true, retryAfterMs: 2000 });
    const quota = mapOpenAiError(new RateLimitError(429, { code: "insufficient_quota" }, "quota", new Headers()));
    expect(quota.retryable).toBe(false);
    expect(mapOpenAiError(new InternalServerError(500, {}, "x", new Headers()))).toMatchObject({ retryable: true });
    expect(mapOpenAiError(new AuthenticationError(401, {}, "x", new Headers()))).toMatchObject({ code: "authentication", retryable: false });
    expect(mapOpenAiError(new APIConnectionTimeoutError())).toMatchObject({ code: "timeout", retryable: true });
  });

  it("retries transient failures for structured output, then validates", async () => {
    let calls = 0;
    const client = {
      responses: {
        parse: async () => {
          calls++;
          if (calls < 3) throw new InternalServerError(503, {}, "unavailable", new Headers());
          return { status: "completed", output_parsed: { n: 3 }, usage: null, model: "gpt-5-mini" };
        },
        create: async () => {
          throw new Error("unused");
        },
      },
      embeddings: { create: async () => ({ data: [], model: "e", usage: { prompt_tokens: 0, total_tokens: 0 } }) },
    } as unknown as OpenAiClientLike;
    const provider = new OpenAiProvider({ config, client, retry: { sleep: async () => {}, random: () => 0 } });
    const res = await provider.generateStructured(z.object({ n: z.number() }), { name: "x", system: "s", user: "u" });
    expect(res.data).toEqual({ n: 3 });
    expect(calls).toBe(3);
  });

  it("gives up after maxRetries and on non-retryable errors", async () => {
    let calls = 0;
    const client = {
      responses: {
        parse: async () => {
          calls++;
          throw new InternalServerError(500, {}, "x", new Headers());
        },
        create: async () => null,
      },
      embeddings: { create: async () => null },
    } as unknown as OpenAiClientLike;
    const provider = new OpenAiProvider({ config, client, retry: { sleep: async () => {} } });
    await expect(provider.generateStructured(z.object({}), { name: "x", system: "s", user: "u" })).rejects.toBeInstanceOf(AiProviderError);
    expect(calls).toBe(3);
  });

  it("rejects structured outputs that fail validation or are refusals", async () => {
    const make = (parsed: unknown) =>
      new OpenAiProvider({
        config: { ...config, maxRetries: 0 },
        client: {
          responses: { parse: async () => ({ status: "completed", output_parsed: parsed, usage: null, model: "m" }), create: async () => null },
          embeddings: { create: async () => null },
        } as unknown as OpenAiClientLike,
      });
    await expect(make(null).generateStructured(z.object({ a: z.string() }), { name: "x", system: "s", user: "u" })).rejects.toMatchObject({ code: "content_filtered" });
    await expect(make({ a: 1 }).generateStructured(z.object({ a: z.string() }), { name: "x", system: "s", user: "u" })).rejects.toMatchObject({ code: "invalid_output" });
  });

  it("sorts embeddings by index", async () => {
    const provider = new OpenAiProvider({
      config,
      client: {
        responses: { parse: async () => null, create: async () => null },
        embeddings: {
          create: async () => ({ data: [{ index: 1, embedding: [2] }, { index: 0, embedding: [1] }], model: "e", usage: { prompt_tokens: 5, total_tokens: 5 } }),
        },
      } as unknown as OpenAiClientLike,
    });
    const r = await provider.embed(["a", "b"]);
    expect(r.vectors).toEqual([[1], [2]]);
    expect(r.usage.inputTokens).toBe(5);
  });
});
