/**
 * Zerrlo AI assistant turn: streams model output, runs the tool loop through the ToolExecutor and
 * surfaces confirmation cards. Bounded by a max-iterations guard and a repeated-call guard.
 */
import type { Locale } from "@syllo/types";
import { AiProviderError, aiErrorMessageKey, type AiErrorCode } from "./errors";
import { buildAssistantSystemPrompt } from "./prompts/system";
import {
  addUsage,
  EMPTY_USAGE,
  type AiProvider,
  type ChatMessage,
  type TokenUsage,
  type ToolCallRequest,
  type UserContentPart,
} from "./provider";
import { guardAssistantOutput, prepareUntrusted, redactPii, wrapUntrusted } from "./safety";
import { toModelToolOutput, type ToolExecutor } from "./tools/executor";
import { TOOL_NAMES, toProviderToolSpecs, type ToolName } from "./tools/definitions";
import type { ImpactReason, MessageRef, ToolContext, ToolExecutionResult, ToolPreview, TurnTrigger } from "./tools/types";
import { canonicalJson } from "./tools/hash";
import { toDate, type InstantLike } from "./time";

export interface AssistantTurnContext {
  userId: string;
  conversationId?: string | null;
  studentFirstName?: string | null;
  gradeLabel?: string | null;
  /** Trusted server-generated summary (counts, next lesson…). */
  contextSummary?: string | null;
  /** What triggered the turn (default "user"). */
  trigger?: TurnTrigger;
  /** Imported material the student attached to this message (fenced as untrusted data). */
  attachments?: ReadonlyArray<{ label: string; text: string }>;
}

export interface RunAssistantTurnInput {
  provider: AiProvider;
  executor: ToolExecutor;
  /** Previous turns (no system message) — e.g. the last 20 messages from ai_messages. */
  history: readonly ChatMessage[];
  userMessage: string | UserContentPart[];
  context: AssistantTurnContext;
  locale: Locale;
  now: InstantLike;
  timezone: string;
  maxIterations?: number;
  /** Subset of tools offered to the model (e.g. by plan). Defaults to all enabled tools. */
  tools?: readonly ToolName[];
  maxOutputTokens?: number;
  signal?: AbortSignal;
}

export type AssistantStopReason = "completed" | "max_iterations" | "repeated_tool_call" | "length" | "content_filter" | "error" | "aborted";

export type AssistantEvent =
  | { type: "text_delta"; delta: string }
  | { type: "tool_call_started"; callId: string; toolName: string }
  | {
      type: "tool_result";
      callId: string;
      toolName: string;
      status: ToolExecutionResult["status"];
      summary: MessageRef | null;
      actionId: string | null;
      undoAvailable: boolean;
    }
  | {
      type: "confirmation_required";
      callId: string;
      toolName: string;
      actionId: string;
      /** For the client confirmation card only. */
      confirmationToken: string;
      expiresAt: string;
      preview: ToolPreview;
      reasons: ImpactReason[];
    }
  | { type: "error"; code: AiErrorCode | "max_iterations" | "repeated_tool_call"; messageKey: string; retryable: boolean }
  | {
      type: "final";
      text: string;
      /** Messages to append to the stored conversation (user, assistant, tool) — without provider replay data. */
      messages: ChatMessage[];
      usage: TokenUsage;
      iterations: number;
      stopReason: AssistantStopReason;
      flags: { unconfirmedActionClaim: boolean; removedMarkers: boolean; pendingConfirmations: number };
    };

const DEFAULT_MAX_ITERATIONS = 6;

function buildUserMessage(
  message: string | UserContentPart[],
  attachments: AssistantTurnContext["attachments"],
): ChatMessage {
  const fenced = (attachments ?? []).map((a) => prepareUntrusted(a.text, a.label));
  if (typeof message === "string") {
    const text = redactPii(message, { keepEmails: true }).text;
    return { role: "user", content: fenced.length ? [text, ...fenced].join("\n\n") : text };
  }
  const parts = message.map((p) => (p.type === "text" ? { ...p, text: redactPii(p.text, { keepEmails: true }).text } : p));
  return { role: "user", content: [...parts, ...fenced.map((text) => ({ type: "text" as const, text }))] };
}

export async function* runAssistantTurn(input: RunAssistantTurnInput): AsyncGenerator<AssistantEvent, void, undefined> {
  const now = toDate(input.now);
  const maxIterations = Math.max(1, input.maxIterations ?? DEFAULT_MAX_ITERATIONS);
  const trigger: TurnTrigger = input.context.trigger ?? "user";
  const toolNames = (input.tools ?? TOOL_NAMES).filter((n) => input.executor.isEnabled(n));
  const toolSpecs = toProviderToolSpecs(toolNames);

  const system: ChatMessage = {
    role: "system",
    content: buildAssistantSystemPrompt({
      now,
      timezone: input.timezone,
      locale: input.locale,
      studentFirstName: input.context.studentFirstName ?? null,
      gradeLabel: input.context.gradeLabel ?? null,
      contextSummary: input.context.contextSummary ?? null,
    }),
  };
  const userMsg = buildUserMessage(input.userMessage, input.context.attachments);
  const turnMessages: ChatMessage[] = [userMsg];
  const working: ChatMessage[] = [system, ...input.history, userMsg];

  const toolCtx: ToolContext = {
    userId: input.context.userId,
    conversationId: input.context.conversationId ?? null,
    locale: input.locale,
    timezone: input.timezone,
    now,
    turnOrigin: { trigger, taintedByUntrustedData: (input.context.attachments?.length ?? 0) > 0 },
    ...(input.signal ? { signal: input.signal } : {}),
  };

  let usage: TokenUsage = { ...EMPTY_USAGE };
  let finalText = "";
  let mutationSucceeded = false;
  let pendingConfirmations = 0;
  let stopReason: AssistantStopReason = "max_iterations";
  let iterations = 0;
  const seenCalls = new Map<string, number>();

  const finish = function* (): Generator<AssistantEvent> {
    const guarded = guardAssistantOutput(finalText, { mutationSucceeded });
    yield {
      type: "final",
      text: guarded.text,
      messages: turnMessages.map((m) => (m.role === "assistant" ? { role: "assistant", content: m.content, ...(m.toolCalls ? { toolCalls: m.toolCalls } : {}) } : m)),
      usage,
      iterations,
      stopReason,
      flags: { unconfirmedActionClaim: guarded.unconfirmedActionClaim, removedMarkers: guarded.removedMarkers, pendingConfirmations },
    };
  };

  for (iterations = 1; iterations <= maxIterations; iterations++) {
    if (input.signal?.aborted) {
      stopReason = "aborted";
      yield* finish();
      return;
    }
    let text = "";
    const calls: ToolCallRequest[] = [];
    let replay: unknown[] | undefined;
    let finishReason: string | null = null;
    let failed: AiProviderError | null = null;

    for await (const ev of input.provider.streamChat(working, toolSpecs, {
      ...(input.maxOutputTokens ? { maxOutputTokens: input.maxOutputTokens } : {}),
      ...(input.signal ? { signal: input.signal } : {}),
    })) {
      if (ev.type === "text_delta") {
        text += ev.delta;
        yield { type: "text_delta", delta: ev.delta };
      } else if (ev.type === "tool_call") {
        calls.push(ev.call);
      } else if (ev.type === "done") {
        usage = addUsage(usage, ev.usage);
        replay = ev.providerReplay;
        finishReason = ev.finishReason;
      } else if (ev.type === "error") {
        failed = ev.error;
        break;
      }
    }

    if (failed) {
      stopReason = failed.code === "aborted" ? "aborted" : "error";
      yield { type: "error", code: failed.code, messageKey: aiErrorMessageKey(failed.code), retryable: failed.retryable };
      finalText += text;
      yield* finish();
      return;
    }

    const assistantMsg: ChatMessage = {
      role: "assistant",
      content: text,
      ...(calls.length ? { toolCalls: calls } : {}),
      ...(replay ? { providerReplay: replay } : {}),
    };
    working.push(assistantMsg);
    turnMessages.push(assistantMsg);
    if (text) finalText += (finalText ? "\n\n" : "") + text;

    if (calls.length === 0) {
      stopReason = finishReason === "length" ? "length" : finishReason === "content_filter" ? "content_filter" : "completed";
      yield* finish();
      return;
    }

    for (const call of calls) {
      const key = `${call.name}:${safeCanonical(call.arguments)}`;
      const count = (seenCalls.get(key) ?? 0) + 1;
      seenCalls.set(key, count);
      if (count > 2) {
        stopReason = "repeated_tool_call";
        yield { type: "error", code: "repeated_tool_call", messageKey: "ai.errors.toolLoop", retryable: false };
        yield* finish();
        return;
      }
      yield { type: "tool_call_started", callId: call.id, toolName: call.name };
      const result = await input.executor.execute({ name: call.name, arguments: call.arguments }, toolCtx);
      if (result.status === "executed") {
        if (result.mutating) mutationSucceeded = true;
        if (result.untrustedContent) toolCtx.turnOrigin = { ...toolCtx.turnOrigin, taintedByUntrustedData: true };
      }
      if (result.status === "confirmation_required") {
        pendingConfirmations++;
        yield {
          type: "confirmation_required",
          callId: call.id,
          toolName: result.toolName,
          actionId: result.actionId,
          confirmationToken: result.confirmationToken,
          expiresAt: result.expiresAt,
          preview: result.preview,
          reasons: result.reasons,
        };
      }
      yield {
        type: "tool_result",
        callId: call.id,
        toolName: call.name,
        status: result.status,
        summary: result.status === "executed" ? result.summary : "message" in result ? result.message : null,
        actionId: "actionId" in result ? result.actionId : null,
        undoAvailable: result.status === "executed" && result.undoAvailable,
      };
      const toolMsg: ChatMessage = {
        role: "tool",
        toolCallId: call.id,
        name: call.name,
        content: toModelToolOutput(result, wrapUntrusted),
      };
      working.push(toolMsg);
      turnMessages.push(toolMsg);
    }
  }

  iterations = maxIterations;
  stopReason = "max_iterations";
  yield { type: "error", code: "max_iterations", messageKey: "ai.errors.maxIterations", retryable: false };
  yield* finish();
}

function safeCanonical(args: string): string {
  try {
    return canonicalJson(JSON.parse(args));
  } catch {
    return args;
  }
}
