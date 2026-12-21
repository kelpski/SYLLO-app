/**
 * ToolExecutor — the single gate between model tool calls and real data.
 *
 * Guarantees:
 * 1. Unknown tools are rejected; every input is validated with zod before any handler runs.
 * 2. Mutating tools are REJECTED when the turn was triggered by untrusted content or a system job.
 * 3. Mutations matching the confirmation policy (deletions, bulk changes, deadline changes on >1
 *    task, external calendar writes, protected commitments, or untrusted data in context) are not
 *    executed: a preview + one-time confirmation token is returned instead.
 * 4. Tokens are random (256-bit), stored only as SHA-256 hashes, bound to user + tool + args hash,
 *    expire (default 10 min) and can be used once (atomic claim in the ActionLogStore).
 * 5. Every mutation attempt is recorded in the action log, with an undo payload when available.
 */
import type { z } from "zod";
import { canonicalJson, randomToken, safeEqual, sha256Hex } from "./hash";
import {
  getToolDefinition,
  type AssistantToolDefinition,
  type ConfirmationPolicy,
  type MutatingToolName,
  type ToolName,
} from "./definitions";
import type {
  ActionLogEntry,
  ActionLogStore,
  ImpactReason,
  MessageRef,
  MutationHandler,
  ToolContext,
  ToolExecutionResult,
  ToolHandlers,
  ToolImpact,
  ToolPreview,
} from "./types";

export interface ToolExecutorOptions {
  handlers: ToolHandlers;
  actionLog: ActionLogStore;
  /** Confirmation token lifetime (default 10 minutes). */
  tokenTtlMs?: number;
  /** How long an executed action can be undone (default 24 h). */
  undoWindowMs?: number;
  /** Injected id generator (default crypto.randomUUID). */
  newId?: () => string;
  /** Restrict available tools (e.g. free plan). Defaults to all. */
  enabledTools?: readonly ToolName[];
}

export interface ToolCallInput {
  name: string;
  /** Parsed object or raw JSON string from the model. */
  arguments: unknown;
  /** Present only when the CLIENT confirms a previously previewed action. */
  confirmationToken?: string;
}

const msg = (key: string, params?: MessageRef["params"]): MessageRef => (params ? { key, params } : { key });

export function evaluateConfirmation(
  policy: ConfirmationPolicy,
  impact: ToolImpact,
  tainted: boolean,
): ImpactReason[] {
  const reasons: ImpactReason[] = [];
  if (policy === "always") reasons.push("policy_always");
  if (policy !== "never" && policy !== "always") {
    const when = new Set(policy.when);
    if (when.has("deletion") && impact.deletions > 0) reasons.push("deletion");
    if (when.has("bulk") && impact.affectedItems > 1) reasons.push("bulk");
    if (when.has("deadline_change_multi") && impact.deadlineChanges > 1) reasons.push("deadline_change_multi");
    if (when.has("external_calendar_write") && impact.externalCalendarWrites > 0) reasons.push("external_calendar_write");
    if (when.has("protected_commitment") && impact.protectedCommitments > 0) reasons.push("protected_commitment");
  }
  // Deletions are always confirmed, whatever the per-tool policy says.
  if (impact.deletions > 0 && !reasons.includes("deletion") && !reasons.includes("policy_always")) reasons.push("deletion");
  if (tainted) reasons.push("untrusted_data_in_context");
  return reasons;
}

export class ToolExecutor {
  private readonly handlers: ToolHandlers;
  private readonly log: ActionLogStore;
  private readonly tokenTtlMs: number;
  private readonly undoWindowMs: number;
  private readonly newId: () => string;
  private readonly enabled: ReadonlySet<string> | null;

  constructor(options: ToolExecutorOptions) {
    this.handlers = options.handlers;
    this.log = options.actionLog;
    this.tokenTtlMs = options.tokenTtlMs ?? 10 * 60_000;
    this.undoWindowMs = options.undoWindowMs ?? 24 * 60 * 60_000;
    this.newId = options.newId ?? (() => globalThis.crypto.randomUUID());
    this.enabled = options.enabledTools ? new Set(options.enabledTools) : null;
  }

  isEnabled(name: string): boolean {
    return getToolDefinition(name) !== undefined && (this.enabled === null || this.enabled.has(name));
  }

  async execute(call: ToolCallInput, ctx: ToolContext): Promise<ToolExecutionResult> {
    const def = getToolDefinition(call.name);
    if (!def || !this.isEnabled(call.name)) {
      return { status: "rejected", toolName: call.name, reason: "unknown_tool", message: msg("ai.tools.unknownTool") };
    }

    // 1) Validate input.
    let raw: unknown = call.arguments;
    if (typeof raw === "string") {
      try {
        raw = raw.trim() === "" ? {} : JSON.parse(raw);
      } catch {
        return {
          status: "invalid_input",
          toolName: def.name,
          issues: [{ path: "", message: "Arguments are not valid JSON" }],
          message: msg("ai.tools.invalidInput"),
        };
      }
    }
    const parsed = (def.input as z.ZodType).safeParse(raw);
    if (!parsed.success) {
      return {
        status: "invalid_input",
        toolName: def.name,
        issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
        message: msg("ai.tools.invalidInput"),
      };
    }
    const input = parsed.data;
    const name = def.name as ToolName;

    // 2) Queries run directly.
    if (!def.mutating) {
      try {
        const handler = this.handlers[name as Exclude<ToolName, MutatingToolName>] as (i: unknown, c: ToolContext) => Promise<unknown>;
        const data = await handler(input, ctx);
        return {
          status: "executed",
          toolName: name,
          mutating: false,
          data,
          actionId: null,
          summary: null,
          undoAvailable: false,
          untrustedContent: def.returnsUntrustedContent === true,
        };
      } catch (error) {
        return this.handlerError(def.name, error);
      }
    }

    // 3) Mutations: origin checks.
    if (ctx.turnOrigin.trigger !== "user") {
      await this.safeInsert(this.baseEntry(name, input, await argsHash(name, input), ctx, "rejected", { error: "untrusted_origin" }));
      return {
        status: "rejected",
        toolName: name,
        reason: "untrusted_origin",
        message: msg("ai.tools.untrustedOrigin"),
      };
    }

    const handler = this.handlers[name as MutatingToolName] as unknown as MutationHandler<MutatingToolName>;
    const hash = await argsHash(name, input);

    // 4) Confirmed execution path.
    if (call.confirmationToken !== undefined) {
      return this.executeWithToken(def, name as MutatingToolName, input, hash, call.confirmationToken, ctx);
    }

    // 5) Preview + policy.
    let preview: ToolPreview;
    try {
      preview = await handler.preview(input as never, ctx);
    } catch (error) {
      return this.handlerError(name, error);
    }
    const reasons = evaluateConfirmation(def.requiresConfirmation, preview.impact, ctx.turnOrigin.taintedByUntrustedData === true);
    if (reasons.length > 0) {
      const token = randomToken();
      const expiresAt = new Date(ctx.now.getTime() + this.tokenTtlMs).toISOString();
      const entry = this.baseEntry(name, input, hash, ctx, "pending_confirmation", {
        preview,
        confirmationTokenHash: await sha256Hex(token),
        confirmationExpiresAt: expiresAt,
      });
      await this.log.insert(entry);
      return { status: "confirmation_required", toolName: name, actionId: entry.id, confirmationToken: token, expiresAt, preview, reasons };
    }

    return this.runMutation(name as MutatingToolName, handler, input, hash, ctx, preview, null);
  }

  /**
   * Confirms a pending action from the client UI using only the token: the stored, already
   * validated arguments are executed (the model never sees or sends the token).
   */
  async confirm(token: string, ctx: ToolContext): Promise<ToolExecutionResult> {
    const entry = await this.log.findByConfirmationTokenHash(await sha256Hex(token), ctx.userId);
    if (!entry) return { status: "rejected", toolName: "", reason: "invalid_token", message: msg("ai.tools.invalidToken") };
    return this.execute({ name: entry.toolName, arguments: entry.args, confirmationToken: token }, ctx);
  }

  /** Declines a pending confirmation (the card's "Cancel" button). */
  async decline(token: string, ctx: ToolContext): Promise<boolean> {
    const entry = await this.log.findByConfirmationTokenHash(await sha256Hex(token), ctx.userId);
    if (!entry || entry.status !== "pending_confirmation") return false;
    await this.log.update(entry.id, ctx.userId, { status: "rejected", error: "declined_by_user", updatedAt: ctx.now.toISOString() });
    return true;
  }

  async undo(actionId: string, ctx: ToolContext): Promise<{ ok: true; message: MessageRef } | { ok: false; reason: "not_undoable" | "undo_window_passed" | "failed"; message: MessageRef }> {
    const entry = await this.log.get(actionId, ctx.userId);
    if (!entry || entry.status !== "executed" || !entry.undo) {
      return { ok: false, reason: "not_undoable", message: msg("ai.tools.notUndoable") };
    }
    if (ctx.now.getTime() - Date.parse(entry.updatedAt) > this.undoWindowMs) {
      return { ok: false, reason: "undo_window_passed", message: msg("ai.tools.undoWindowPassed") };
    }
    try {
      const message = await this.handlers.undo(entry.toolName as MutatingToolName, entry.undo, ctx);
      await this.log.update(entry.id, ctx.userId, { status: "undone", updatedAt: ctx.now.toISOString() });
      return { ok: true, message };
    } catch (error) {
      return { ok: false, reason: "failed", message: msg("ai.tools.undoFailed") };
    }
  }

  // ── internals ──────────────────────────────────────────────────────────────

  private async executeWithToken(
    def: AssistantToolDefinition,
    name: MutatingToolName,
    input: unknown,
    hash: string,
    token: string,
    ctx: ToolContext,
  ): Promise<ToolExecutionResult> {
    const tokenHash = await sha256Hex(token);
    const entry = await this.log.findByConfirmationTokenHash(tokenHash, ctx.userId);
    const reject = (reason: "invalid_token" | "token_expired" | "token_mismatch" | "token_used"): ToolExecutionResult => ({
      status: "rejected",
      toolName: name,
      reason,
      message: msg(`ai.tools.${reason === "invalid_token" ? "invalidToken" : reason === "token_expired" ? "tokenExpired" : reason === "token_used" ? "tokenUsed" : "tokenMismatch"}`),
    });
    if (!entry || entry.userId !== ctx.userId || !entry.confirmationTokenHash || !safeEqual(entry.confirmationTokenHash, tokenHash)) {
      return reject("invalid_token");
    }
    if (entry.toolName !== name || !safeEqual(entry.argsHash, hash)) return reject("token_mismatch");
    if (entry.status !== "pending_confirmation") return reject("token_used");
    if (!entry.confirmationExpiresAt || Date.parse(entry.confirmationExpiresAt) <= ctx.now.getTime()) {
      await this.safeUpdate(entry.id, ctx, { status: "expired" });
      return reject("token_expired");
    }
    if (!(await this.log.claimPendingConfirmation(entry.id, ctx.userId))) return reject("token_used");

    const handler = this.handlers[name] as unknown as MutationHandler<MutatingToolName>;
    // Re-run the preview so the state is re-checked right before writing (ownership, staleness).
    let preview: ToolPreview;
    try {
      preview = await handler.preview(input as never, ctx);
    } catch (error) {
      await this.safeUpdate(entry.id, ctx, { status: "failed", error: errorText(error) });
      return this.handlerError(def.name, error);
    }
    return this.runMutation(name, handler, input, hash, ctx, preview, entry.id);
  }

  private async runMutation(
    name: MutatingToolName,
    handler: MutationHandler<MutatingToolName>,
    input: unknown,
    hash: string,
    ctx: ToolContext,
    preview: ToolPreview,
    existingEntryId: string | null,
  ): Promise<ToolExecutionResult> {
    const entryId = existingEntryId ?? this.newId();
    if (!existingEntryId) {
      await this.log.insert(this.baseEntry(name, input, hash, ctx, "executing", { preview, id: entryId }));
    }
    try {
      const result = await handler.execute(input as never, ctx);
      await this.safeUpdate(entryId, ctx, {
        status: "executed",
        result: result.data,
        undo: result.undo,
        preview,
        confirmationTokenHash: null,
      });
      return {
        status: "executed",
        toolName: name,
        mutating: true,
        data: result.data,
        actionId: entryId,
        summary: result.summary,
        undoAvailable: result.undo !== null,
        untrustedContent: false,
      };
    } catch (error) {
      await this.safeUpdate(entryId, ctx, { status: "failed", error: errorText(error) });
      return this.handlerError(name, error);
    }
  }

  private baseEntry(
    name: ToolName,
    args: unknown,
    hash: string,
    ctx: ToolContext,
    status: ActionLogEntry["status"],
    extra: Partial<ActionLogEntry> = {},
  ): ActionLogEntry {
    const now = ctx.now.toISOString();
    return {
      id: this.newId(),
      userId: ctx.userId,
      conversationId: ctx.conversationId ?? null,
      toolName: name,
      args,
      argsHash: hash,
      status,
      origin: ctx.turnOrigin.trigger,
      preview: null,
      result: null,
      undo: null,
      confirmationTokenHash: null,
      confirmationExpiresAt: null,
      createdAt: now,
      updatedAt: now,
      error: null,
      ...extra,
    };
  }

  private async safeInsert(entry: ActionLogEntry): Promise<void> {
    try {
      await this.log.insert(entry);
    } catch {
      /* logging a rejection must not mask the rejection itself */
    }
  }

  private async safeUpdate(id: string, ctx: ToolContext, patch: Partial<ActionLogEntry>): Promise<void> {
    await this.log.update(id, ctx.userId, { ...patch, updatedAt: ctx.now.toISOString() });
  }

  private handlerError(toolName: string, error: unknown): ToolExecutionResult {
    const known = error as { messageKey?: unknown; retryable?: unknown };
    return {
      status: "error",
      toolName,
      message: msg(typeof known?.messageKey === "string" ? known.messageKey : "ai.tools.failed"),
      retryable: known?.retryable === true,
    };
  }
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message.slice(0, 500) : String(error).slice(0, 500);
}

export async function argsHash(toolName: string, input: unknown): Promise<string> {
  return sha256Hex(`${toolName}:${canonicalJson(input)}`);
}

export function createToolExecutor(options: ToolExecutorOptions): ToolExecutor {
  return new ToolExecutor(options);
}

/**
 * Serialises a tool result for the MODEL. Confirmation tokens are stripped; untrusted content is
 * fenced as data.
 */
export function toModelToolOutput(result: ToolExecutionResult, wrap: (content: string, label: string) => string): string {
  switch (result.status) {
    case "executed": {
      const json = JSON.stringify({ status: "executed", data: result.data, undoAvailable: result.undoAvailable });
      return result.untrustedContent ? wrap(json, `${result.toolName} result`) : json;
    }
    case "confirmation_required":
      return JSON.stringify({
        status: "confirmation_required",
        note: "Not executed. The student must confirm this in the app. Do not claim it was done.",
        preview: { summary: result.preview.summary, changes: result.preview.changes.slice(0, 20), impact: result.preview.impact },
        reasons: result.reasons,
      });
    case "rejected":
      return JSON.stringify({ status: "rejected", reason: result.reason });
    case "invalid_input":
      return JSON.stringify({ status: "invalid_input", issues: result.issues.slice(0, 10) });
    case "error":
      return JSON.stringify({ status: "error", retryable: result.retryable });
  }
}
