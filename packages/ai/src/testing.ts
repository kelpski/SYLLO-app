/**
 * TEST DOUBLES ONLY — import from "@syllo/ai/testing" in test files. Never use in production
 * code paths: these return scripted responses, not real model output.
 */
import type { z } from "zod";
import { AiProviderError } from "./errors";
import type {
  AiProvider,
  ChatMessage,
  EmbeddingResult,
  ProviderStreamEvent,
  ProviderToolSpec,
  StructuredInput,
  StructuredResult,
} from "./provider";
import { EMPTY_USAGE } from "./provider";

export type ScriptedTurn =
  | { text?: string; toolCalls?: Array<{ id?: string; name: string; arguments: unknown }> }
  | { error: AiProviderError };

export interface FakeAiProviderOptions {
  /** Assistant turns returned by successive `streamChat` calls. */
  turns?: ScriptedTurn[];
  /** Structured outputs by schema name (or a function computing one). */
  structured?: Record<string, unknown | ((input: StructuredInput) => unknown)>;
}

export class FakeAiProvider implements AiProvider {
  readonly id = "fake";
  readonly chatCalls: Array<{ messages: ChatMessage[]; tools: ProviderToolSpec[] }> = [];
  readonly structuredCalls: StructuredInput[] = [];
  private turnIndex = 0;
  private callSeq = 0;

  constructor(private readonly options: FakeAiProviderOptions = {}) {}

  async generateStructured<T>(schema: z.ZodType<T>, input: StructuredInput): Promise<StructuredResult<T>> {
    this.structuredCalls.push(input);
    const entry = this.options.structured?.[input.name];
    if (entry === undefined) throw new AiProviderError(`No scripted output for ${input.name}`, { code: "unknown", retryable: false });
    const value = typeof entry === "function" ? (entry as (i: StructuredInput) => unknown)(input) : entry;
    return { data: schema.parse(value), usage: { inputTokens: 10, outputTokens: 5, cachedInputTokens: 0, totalTokens: 15 }, model: "fake" };
  }

  async *streamChat(messages: ChatMessage[], tools: ProviderToolSpec[]): AsyncIterable<ProviderStreamEvent> {
    this.chatCalls.push({ messages: structuredClone(messages), tools });
    const turn = this.options.turns?.[this.turnIndex++] ?? { text: "" };
    if ("error" in turn) {
      yield { type: "error", error: turn.error };
      return;
    }
    if (turn.text) {
      for (const chunk of turn.text.match(/.{1,12}/gs) ?? []) yield { type: "text_delta", delta: chunk };
    }
    for (const call of turn.toolCalls ?? []) {
      yield {
        type: "tool_call",
        call: {
          id: call.id ?? `call_${++this.callSeq}`,
          name: call.name,
          arguments: typeof call.arguments === "string" ? call.arguments : JSON.stringify(call.arguments),
        },
      };
    }
    yield {
      type: "done",
      finishReason: turn.toolCalls?.length ? "tool_calls" : "stop",
      usage: { inputTokens: 100, outputTokens: 20, cachedInputTokens: 0, totalTokens: 120 },
      model: "fake",
    };
  }

  async embed(texts: string[]): Promise<EmbeddingResult> {
    return { vectors: texts.map((t) => [t.length, 0, 0]), model: "fake", usage: EMPTY_USAGE };
  }
}
