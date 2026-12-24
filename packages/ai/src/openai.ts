/**
 * OpenAI implementation of `AiProvider` using the Responses API (openai Node SDK v7).
 * SERVER-ONLY: requires OPENAI_API_KEY. Uses `store: false` so student data is not retained
 * as stored responses; reasoning state is replayed via encrypted reasoning items instead.
 */
import OpenAI, {
  APIConnectionError,
  APIConnectionTimeoutError,
  APIError,
  APIUserAbortError,
} from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import { toResponseInputItems } from "openai/lib/responses/ResponseInputItems";
import type {
  FunctionTool,
  Response as OpenAiResponse,
  ResponseInputContent,
  ResponseInputItem,
  ResponseStreamEvent,
  ResponseUsage,
} from "openai/resources/responses/responses";
import type { z } from "zod";
import { isAiConfigured, type AiConfig } from "./config";
import { AiOutputValidationError, AiProviderError, AiUnavailableError } from "./errors";
import type {
  AiProvider,
  ChatMessage,
  EmbeddingResult,
  FinishReason,
  ProviderStreamEvent,
  ProviderToolSpec,
  StreamChatOptions,
  StructuredInput,
  StructuredResult,
  TokenUsage,
  UserContentPart,
} from "./provider";
import { EMPTY_USAGE } from "./provider";
import { withRetry, type RetryOptions } from "./retry";

/** Minimal surface of the SDK client we use — lets tests inject a stub. */
export interface OpenAiClientLike {
  responses: Pick<OpenAI["responses"], "create" | "parse">;
  embeddings: Pick<OpenAI["embeddings"], "create">;
}

export interface OpenAiProviderOptions {
  config: AiConfig;
  /** Injected client (tests). Defaults to a real `OpenAI` client built from config. */
  client?: OpenAiClientLike;
  retry?: Partial<Omit<RetryOptions, "maxRetries">>;
}

export function createOpenAiProvider(options: OpenAiProviderOptions): OpenAiProvider {
  return new OpenAiProvider(options);
}

export class OpenAiProvider implements AiProvider {
  readonly id = "openai";
  private readonly config: AiConfig;
  private readonly client: OpenAiClientLike;
  private readonly retry: RetryOptions;

  constructor(options: OpenAiProviderOptions) {
    this.config = options.config;
    if (options.client) {
      this.client = options.client;
    } else {
      if (!isAiConfigured(options.config)) throw new AiUnavailableError();
      this.client = new OpenAI({
        apiKey: options.config.apiKey,
        ...(options.config.baseUrl ? { baseURL: options.config.baseUrl } : {}),
        // Retries are handled by `withRetry` so behaviour is uniform and observable.
        maxRetries: 0,
        timeout: options.config.requestTimeoutMs,
      });
    }
    this.retry = { maxRetries: options.config.maxRetries, ...options.retry };
  }

  private model(purpose: "text" | "vision" = "text"): string {
    return purpose === "vision" ? this.config.visionModel : this.config.textModel;
  }

  private reasoningParams(): { reasoning?: { effort: NonNullable<AiConfig["reasoningEffort"]> } } {
    return this.config.reasoningEffort ? { reasoning: { effort: this.config.reasoningEffort } } : {};
  }

  async generateStructured<T>(schema: z.ZodType<T>, input: StructuredInput): Promise<StructuredResult<T>> {
    const model = this.model(input.purpose);
    const response = await withRetry(
      async () => {
        try {
          return await this.client.responses.parse(
            {
              model,
              instructions: input.system,
              input: [{ role: "user", content: toInputContent(input.user) }],
              text: { format: zodTextFormat(schema, input.name) },
              store: false,
              max_output_tokens: input.maxOutputTokens ?? this.config.maxOutputTokens,
              ...this.reasoningParams(),
            },
            { signal: input.signal, timeout: this.config.requestTimeoutMs },
          );
        } catch (error) {
          throw mapOpenAiError(error);
        }
      },
      { ...this.retry, signal: input.signal },
    );

    if (response.status === "incomplete") {
      const reason = response.incomplete_details?.reason;
      throw new AiProviderError(`Structured output incomplete: ${reason ?? "unknown"}`, {
        code: reason === "content_filter" ? "content_filtered" : "invalid_output",
        retryable: false,
      });
    }
    const parsed = response.output_parsed as unknown;
    if (parsed === null || parsed === undefined) {
      throw new AiProviderError("Model returned no structured output (refusal or empty).", {
        code: "content_filtered",
        retryable: false,
      });
    }
    // Defence in depth: validate again with the caller's schema.
    const check = schema.safeParse(parsed);
    if (!check.success) throw new AiOutputValidationError("Structured output failed validation", check.error.issues);
    return { data: check.data, usage: mapUsage(response.usage), model: response.model ?? model };
  }

  async *streamChat(
    messages: ChatMessage[],
    tools: ProviderToolSpec[],
    options: StreamChatOptions = {},
  ): AsyncIterable<ProviderStreamEvent> {
    const model = this.model(options.purpose);
    const { instructions, input } = toResponsesInput(messages);
    let stream: AsyncIterable<ResponseStreamEvent>;
    try {
      stream = await withRetry(
        async () => {
          try {
            return await this.client.responses.create(
              {
                model,
                ...(instructions ? { instructions } : {}),
                input,
                tools: tools.map(toFunctionTool),
                tool_choice: tools.length > 0 ? "auto" : "none",
                stream: true,
                store: false,
                max_output_tokens: options.maxOutputTokens ?? this.config.maxOutputTokens,
                ...this.reasoningParams(),
                ...(this.config.reasoningEffort ? { include: ["reasoning.encrypted_content" as const] } : {}),
              },
              { signal: options.signal, timeout: this.config.requestTimeoutMs },
            );
          } catch (error) {
            throw mapOpenAiError(error);
          }
        },
        { ...this.retry, signal: options.signal },
      );
    } catch (error) {
      yield { type: "error", error: mapOpenAiError(error) };
      return;
    }
    yield* mapResponseStream(stream, model);
  }

  async embed(texts: string[], options: { signal?: AbortSignal } = {}): Promise<EmbeddingResult> {
    if (texts.length === 0) return { vectors: [], model: this.config.embeddingModel, usage: EMPTY_USAGE };
    const res = await withRetry(
      async () => {
        try {
          return await this.client.embeddings.create(
            { model: this.config.embeddingModel, input: texts },
            { signal: options.signal, timeout: this.config.requestTimeoutMs },
          );
        } catch (error) {
          throw mapOpenAiError(error);
        }
      },
      { ...this.retry, signal: options.signal },
    );
    const vectors = [...res.data].sort((a, b) => a.index - b.index).map((d) => d.embedding as number[]);
    const inputTokens = res.usage?.prompt_tokens ?? 0;
    return {
      vectors,
      model: res.model,
      usage: { inputTokens, outputTokens: 0, cachedInputTokens: 0, totalTokens: res.usage?.total_tokens ?? inputTokens },
    };
  }
}

// ── Mapping helpers (exported for tests) ──────────────────────────────────────

export async function* mapResponseStream(
  stream: AsyncIterable<ResponseStreamEvent>,
  model: string,
): AsyncIterable<ProviderStreamEvent> {
  let sawToolCall = false;
  try {
    for await (const event of stream) {
      switch (event.type) {
        case "response.output_text.delta":
          if (event.delta) yield { type: "text_delta", delta: event.delta };
          break;
        case "response.output_item.done":
          if (event.item.type === "function_call") {
            sawToolCall = true;
            yield {
              type: "tool_call",
              call: { id: event.item.call_id, name: event.item.name, arguments: event.item.arguments },
            };
          }
          break;
        case "response.completed":
          yield finalEvent(event.response, sawToolCall ? "tool_calls" : "stop", model);
          return;
        case "response.incomplete": {
          const reason = event.response.incomplete_details?.reason;
          yield finalEvent(event.response, reason === "content_filter" ? "content_filter" : "length", model);
          return;
        }
        case "response.failed":
          yield {
            type: "error",
            error: new AiProviderError(event.response.error?.message ?? "Response failed", {
              code: "provider_unavailable",
              retryable: true,
            }),
          };
          return;
        case "error":
          yield {
            type: "error",
            error: new AiProviderError(event.message ?? "Stream error", { code: "provider_unavailable", retryable: true }),
          };
          return;
        default:
          break;
      }
    }
    yield {
      type: "error",
      error: new AiProviderError("Stream ended without completion", { code: "provider_unavailable", retryable: true }),
    };
  } catch (error) {
    yield { type: "error", error: mapOpenAiError(error) };
  }
}

function finalEvent(response: OpenAiResponse, finishReason: FinishReason, model: string): ProviderStreamEvent {
  let providerReplay: unknown[] | undefined;
  try {
    providerReplay = toResponseInputItems(response.output ?? []);
  } catch {
    providerReplay = undefined;
  }
  return {
    type: "done",
    finishReason,
    usage: mapUsage(response.usage),
    model: response.model ?? model,
    ...(providerReplay ? { providerReplay } : {}),
  };
}

export function mapUsage(usage: ResponseUsage | null | undefined): TokenUsage {
  if (!usage) return { ...EMPTY_USAGE };
  return {
    inputTokens: usage.input_tokens ?? 0,
    outputTokens: usage.output_tokens ?? 0,
    cachedInputTokens: usage.input_tokens_details?.cached_tokens ?? 0,
    totalTokens: usage.total_tokens ?? (usage.input_tokens ?? 0) + (usage.output_tokens ?? 0),
  };
}

export function toFunctionTool(tool: ProviderToolSpec): FunctionTool {
  return {
    type: "function",
    name: tool.name,
    description: tool.description,
    parameters: tool.parameters,
    // Non-strict: optional fields are allowed; every call is re-validated with zod by the executor.
    strict: false,
  };
}

export function toInputContent(user: string | UserContentPart[]): ResponseInputContent[] {
  if (typeof user === "string") return [{ type: "input_text", text: user }];
  return user.map((part): ResponseInputContent => {
    if (part.type === "text") return { type: "input_text", text: part.text };
    const url = part.url ?? (part.base64 ? `data:${part.mimeType ?? "image/png"};base64,${part.base64}` : undefined);
    if (!url) throw new AiProviderError("Image part needs url or base64", { code: "invalid_request", retryable: false });
    return { type: "input_image", image_url: url, detail: part.detail ?? "high" };
  });
}

export function toResponsesInput(messages: ChatMessage[]): { instructions: string; input: ResponseInputItem[] } {
  const instructions: string[] = [];
  const input: ResponseInputItem[] = [];
  let seenNonSystem = false;
  for (const m of messages) {
    switch (m.role) {
      case "system":
        if (!seenNonSystem) instructions.push(m.content);
        else input.push({ role: "developer", content: m.content });
        break;
      case "user":
        seenNonSystem = true;
        input.push({ role: "user", content: typeof m.content === "string" ? m.content : toInputContent(m.content) });
        break;
      case "assistant":
        seenNonSystem = true;
        if (m.providerReplay && m.providerReplay.length > 0) {
          input.push(...(m.providerReplay as ResponseInputItem[]));
        } else {
          if (m.content) input.push({ role: "assistant", content: m.content });
          for (const call of m.toolCalls ?? []) {
            input.push({ type: "function_call", call_id: call.id, name: call.name, arguments: call.arguments });
          }
        }
        break;
      case "tool":
        seenNonSystem = true;
        input.push({ type: "function_call_output", call_id: m.toolCallId, output: m.content });
        break;
    }
  }
  return { instructions: instructions.join("\n\n"), input };
}

function retryAfter(headers: Headers | undefined): number | undefined {
  const raw = headers?.get?.("retry-after-ms") ?? null;
  if (raw && Number.isFinite(Number(raw))) return Number(raw);
  const secs = headers?.get?.("retry-after") ?? null;
  if (secs && Number.isFinite(Number(secs))) return Number(secs) * 1000;
  return undefined;
}

export function mapOpenAiError(error: unknown): AiProviderError {
  if (error instanceof AiProviderError) return error;
  if (error instanceof APIUserAbortError) {
    return new AiProviderError("Request aborted", { code: "aborted", retryable: false, cause: error });
  }
  if (error instanceof APIConnectionTimeoutError) {
    return new AiProviderError("AI request timed out", { code: "timeout", retryable: true, cause: error });
  }
  if (error instanceof APIConnectionError) {
    return new AiProviderError("Could not reach AI provider", { code: "provider_unavailable", retryable: true, cause: error });
  }
  if (error instanceof APIError) {
    const status = error.status;
    const code = (error as { code?: string | null }).code ?? undefined;
    if (status === 429) {
      if (code === "insufficient_quota") {
        return new AiProviderError("AI quota exhausted", { code: "provider_unavailable", retryable: false, status, cause: error });
      }
      return new AiProviderError("AI rate limited", {
        code: "rate_limited",
        retryable: true,
        status,
        cause: error,
        retryAfterMs: retryAfter(error.headers as Headers | undefined),
      });
    }
    if (status === 401 || status === 403) {
      return new AiProviderError("AI authentication failed", { code: "authentication", retryable: false, status, cause: error });
    }
    if (status === 408 || status === 409 || (status !== undefined && status >= 500)) {
      return new AiProviderError("AI provider error", { code: "provider_unavailable", retryable: true, status, cause: error });
    }
    // OpenAI's own error code, parameter and message describe the request problem (unknown
    // model, unsupported parameter, …) and never contain the student's content, so they are
    // safe to include for diagnosis. Kept short.
    const param = (error as { param?: string | null }).param ?? undefined;
    const detail = [code, param ? `param=${param}` : undefined, (error.message ?? "").slice(0, 200)]
      .filter(Boolean)
      .join(" ");
    return new AiProviderError(`AI request rejected (${status ?? "?"}${detail ? `: ${detail}` : ""})`, {
      code: "invalid_request",
      retryable: false,
      status,
      cause: error,
    });
  }
  if (error instanceof Error && error.name === "ZodError") {
    return new AiOutputValidationError("Structured output failed validation", (error as { issues?: unknown }).issues);
  }
  if (error instanceof Error && /LengthFinishReason/.test(error.constructor.name)) {
    return new AiProviderError("AI output truncated", { code: "invalid_output", retryable: false, cause: error });
  }
  if (error instanceof Error && /ContentFilter/.test(error.constructor.name)) {
    return new AiProviderError("AI output filtered", { code: "content_filtered", retryable: false, cause: error });
  }
  return new AiProviderError(error instanceof Error ? error.message : "Unknown AI error", {
    code: "unknown",
    retryable: false,
    cause: error,
  });
}
