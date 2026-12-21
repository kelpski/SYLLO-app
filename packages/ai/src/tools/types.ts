import type { Locale } from "@syllo/types";
import type { MutatingToolName, QueryToolName, ToolInput, ToolName } from "./definitions";

/** A translatable message: i18n key + interpolation params. */
export interface MessageRef {
  key: string;
  params?: Record<string, string | number>;
}

/**
 * Where the content that triggered this turn came from.
 * - "user": the student typed/spoke it in the assistant.
 * - "untrusted_content": the turn was started from imported material (Smart Import text,
 *   shared document, calendar description, teacher message). Mutating tools are REJECTED.
 * - "system": a server job (e.g. weekly report). Mutating tools are rejected too.
 */
export type TurnTrigger = "user" | "untrusted_content" | "system";

export interface TurnOrigin {
  trigger: TurnTrigger;
  /**
   * Set by the assistant loop once a tool result with untrusted content entered the context in
   * this turn. Mutating tools then always require confirmation (escalation, not rejection).
   */
  taintedByUntrustedData?: boolean;
}

export interface ToolContext {
  userId: string;
  conversationId?: string | null;
  locale: Locale;
  timezone: string;
  now: Date;
  turnOrigin: TurnOrigin;
  signal?: AbortSignal;
}

/** What a mutation would change; computed by the handler WITHOUT writing anything. */
export interface ToolImpact {
  /** Items created/changed/deleted. */
  affectedItems: number;
  deletions: number;
  /** Tasks whose due date/time would change. */
  deadlineChanges: number;
  /** Writes to Google/Outlook/device calendars. */
  externalCalendarWrites: number;
  /** Protected commitments (lessons, training, sleep, work…) touched. */
  protectedCommitments: number;
}

export interface PreviewChange {
  kind: "create" | "update" | "delete" | "move" | "complete";
  entity: "task" | "subtask" | "study_session" | "event" | "reminder" | "flashcard_deck" | "practice_test";
  entityId: string | null;
  /** Plain label (task title etc.) — user data, not a UI string. */
  label: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
}

export interface ToolPreview {
  summary: MessageRef;
  changes: PreviewChange[];
  impact: ToolImpact;
}

/** Opaque data the handler needs to revert an executed mutation. */
export interface UndoPayload {
  kind: string;
  data: unknown;
}

export interface MutationResult {
  /** Returned to the model (keep it small, no secrets). */
  data: unknown;
  summary: MessageRef;
  undo: UndoPayload | null;
}

export type QueryHandler<N extends QueryToolName> = (input: ToolInput<N>, ctx: ToolContext) => Promise<unknown>;

export interface MutationHandler<N extends MutatingToolName> {
  /** Computes the preview/impact. MUST NOT write. MUST verify ownership (user_id = ctx.userId). */
  preview(input: ToolInput<N>, ctx: ToolContext): Promise<ToolPreview>;
  /** Performs the change. MUST re-verify ownership server-side. */
  execute(input: ToolInput<N>, ctx: ToolContext): Promise<MutationResult>;
}

/**
 * Implemented by packages/api with real database access (RLS-protected client bound to the user).
 * Every handler re-validates ownership; the executor validates input and enforces policy.
 */
export type ToolHandlers = { [N in QueryToolName]: QueryHandler<N> } & { [N in MutatingToolName]: MutationHandler<N> } & {
  /** Reverts an executed mutation using its stored undo payload. */
  undo(toolName: MutatingToolName, payload: UndoPayload, ctx: ToolContext): Promise<MessageRef>;
};

export type ActionStatus =
  | "pending_confirmation"
  | "executing"
  | "executed"
  | "rejected"
  | "failed"
  | "undone"
  | "expired";

/** Row shape for `ai_action_logs` (see packages/database). */
export interface ActionLogEntry {
  id: string;
  userId: string;
  conversationId: string | null;
  toolName: ToolName;
  /** Validated arguments. */
  args: unknown;
  argsHash: string;
  status: ActionStatus;
  origin: TurnTrigger;
  preview: ToolPreview | null;
  result: unknown;
  undo: UndoPayload | null;
  /** SHA-256 hex of the confirmation token (never the token itself). */
  confirmationTokenHash: string | null;
  confirmationExpiresAt: string | null;
  createdAt: string;
  updatedAt: string;
  error: string | null;
}

export interface ActionLogStore {
  insert(entry: ActionLogEntry): Promise<void>;
  update(id: string, userId: string, patch: Partial<Omit<ActionLogEntry, "id" | "userId">>): Promise<void>;
  get(id: string, userId: string): Promise<ActionLogEntry | null>;
  findByConfirmationTokenHash(tokenHash: string, userId: string): Promise<ActionLogEntry | null>;
  /**
   * Atomically moves a `pending_confirmation` entry to `executing`, returning true only
   * for the first caller (e.g. `UPDATE … SET status='executing' WHERE id=$1 AND status='pending_confirmation'`).
   */
  claimPendingConfirmation(id: string, userId: string): Promise<boolean>;
}

export type RejectionReason =
  | "unknown_tool"
  | "untrusted_origin"
  | "invalid_token"
  | "token_expired"
  | "token_mismatch"
  | "token_used"
  | "not_undoable"
  | "undo_window_passed";

export type ToolExecutionResult =
  | {
      status: "executed";
      toolName: ToolName;
      mutating: boolean;
      data: unknown;
      actionId: string | null;
      summary: MessageRef | null;
      undoAvailable: boolean;
      untrustedContent: boolean;
    }
  | {
      status: "confirmation_required";
      toolName: ToolName;
      actionId: string;
      /** Give ONLY to the client UI (confirmation card). Never to the model. */
      confirmationToken: string;
      expiresAt: string;
      preview: ToolPreview;
      reasons: Array<ImpactReason>;
    }
  | { status: "rejected"; toolName: string; reason: RejectionReason; message: MessageRef }
  | { status: "invalid_input"; toolName: string; issues: Array<{ path: string; message: string }>; message: MessageRef }
  | { status: "error"; toolName: string; message: MessageRef; retryable: boolean };

export type ImpactReason =
  | "policy_always"
  | "bulk"
  | "deletion"
  | "deadline_change_multi"
  | "external_calendar_write"
  | "protected_commitment"
  | "untrusted_data_in_context";
