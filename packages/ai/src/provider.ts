/**
 * Provider-agnostic AI interface. `packages/api` depends only on this interface so the model
 * vendor can be swapped (or faked in tests) without touching product logic.
 */
import type { z } from "zod";
import type { AiProviderError } from "./errors";

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  totalTokens: number;
}

export const EMPTY_USAGE: TokenUsage = { inputTokens: 0, outputTokens: 0, cachedInputTokens: 0, totalTokens: 0 };

export function addUsage(a: TokenUsage, b: TokenUsage): TokenUsage {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cachedInputTokens: a.cachedInputTokens + b.cachedInputTokens,
    totalTokens: a.totalTokens + b.totalTokens,
  };
}

/** Content parts a user message can carry (text, images, extracted document text). */
export type UserContentPart =
  | { type: "text"; text: string }
  | {
      type: "image";
      /** HTTPS URL (e.g. short-lived signed storage URL) … */
      url?: string;
      /** … or raw base64 data (without the `data:` prefix). */
      base64?: string;
      mimeType?: string;
      detail?: "low" | "high" | "auto";
    };

export interface ToolCallRequest {
  /** Provider call id; tool results must reference it. */
  id: string;
  name: string;
  /** Raw JSON string as produced by the model — always validated before use. */
  arguments: string;
}

export type ChatMessage =
  | { role: "system"; content: string }
  | { role: "user"; content: string | UserContentPart[] }
  | {
      role: "assistant";
      content: string;
      toolCalls?: ToolCallRequest[];
      /**
       * Opaque provider items (e.g. OpenAI reasoning + function_call items) that must be replayed
       * verbatim on the next request. Never inspect or persist outside the current turn.
       */
      providerReplay?: unknown[];
    }
  | { role: "tool"; toolCallId: string; name: string; content: string };

export interface ProviderToolSpec {
  name: string;
  description: string;
  /** JSON Schema of the arguments object. */
  parameters: Record<string, unknown>;
}

export type FinishReason = "stop" | "tool_calls" | "length" | "content_filter" | "error";

export type ProviderStreamEvent =
  | { type: "text_delta"; delta: string }
  | { type: "tool_call"; call: ToolCallRequest }
  | {
      type: "done";
      finishReason: FinishReason;
      usage: TokenUsage;
      model: string;
      /** Items the caller should attach to the assistant history message (see ChatMessage). */
      providerReplay?: unknown[];
    }
  | { type: "error"; error: AiProviderError };

export type ModelPurpose = "text" | "vision";

export interface StructuredInput {
  /** Schema/format name (snake_case), shown to the model. */
  name: string;
  /** System / developer instructions. */
  system: string;
  /** User content: plain text or multi-part (images). */
  user: string | UserContentPart[];
  purpose?: ModelPurpose;
  maxOutputTokens?: number;
  signal?: AbortSignal;
}

export interface StructuredResult<T> {
  data: T;
  usage: TokenUsage;
  model: string;
}

export interface StreamChatOptions {
  purpose?: ModelPurpose;
  maxOutputTokens?: number;
  signal?: AbortSignal;
}

export interface EmbeddingResult {
  vectors: number[][];
  model: string;
  usage: TokenUsage;
}

export interface AiProvider {
  readonly id: string;
  /** Returns model output validated against `schema`; throws AiProviderError otherwise. */
  generateStructured<T>(schema: z.ZodType<T>, input: StructuredInput): Promise<StructuredResult<T>>;
  /** Streams a chat turn. Never throws once iteration starts: failures arrive as `error` events. */
  streamChat(
    messages: ChatMessage[],
    tools: ProviderToolSpec[],
    options?: StreamChatOptions,
  ): AsyncIterable<ProviderStreamEvent>;
  embed(texts: string[], options?: { signal?: AbortSignal }): Promise<EmbeddingResult>;
}
