/**
 * ActionLogStore on `ai_action_logs` (server-only table: written with the service-role client,
 * always scoped by user_id). Only the SHA-256 hash of a confirmation token is stored.
 *
 * DB enum `ai_action_status` is coarser than the executor's statuses:
 *   pending_confirmation ⇄ previewed · executing ⇄ confirmed · executed · undone ·
 *   failed (error = "rejected:…" | "expired" | message) ⇄ rejected | expired | failed
 */
import type { ActionLogEntry, ActionLogStore, ActionStatus, ToolName, TurnTrigger, ToolPreview, UndoPayload } from "@syllo/ai";
import type { Json, SylloClient } from "@syllo/database";

type DbStatus = "previewed" | "confirmed" | "executed" | "failed" | "undone";

export function toDbStatus(status: ActionStatus): { status: DbStatus; error?: string } {
  switch (status) {
    case "pending_confirmation":
      return { status: "previewed" };
    case "executing":
      return { status: "confirmed" };
    case "executed":
      return { status: "executed" };
    case "undone":
      return { status: "undone" };
    case "rejected":
      return { status: "failed", error: "rejected" };
    case "expired":
      return { status: "failed", error: "expired" };
    case "failed":
      return { status: "failed" };
  }
}

export function fromDbStatus(status: DbStatus, error: string | null): ActionStatus {
  switch (status) {
    case "previewed":
      return "pending_confirmation";
    case "confirmed":
      return "executing";
    case "executed":
      return "executed";
    case "undone":
      return "undone";
    case "failed":
      if (error?.startsWith("rejected") || error === "declined_by_user" || error === "untrusted_origin") return "rejected";
      if (error === "expired") return "expired";
      return "failed";
  }
}

interface StoredArguments {
  args: unknown;
  argsHash: string;
  origin: TurnTrigger;
}

interface ActionRow {
  id: string;
  user_id: string;
  conversation_id: string | null;
  tool_name: string;
  arguments: Json;
  preview: Json | null;
  status: DbStatus;
  confirmation_token: string | null;
  confirmation_expires_at: string | null;
  result: Json | null;
  error: string | null;
  undo_payload: Json | null;
  created_at: string;
  updated_at: string;
}

export function rowToEntry(row: ActionRow): ActionLogEntry {
  const stored = (row.arguments ?? {}) as unknown as Partial<StoredArguments>;
  return {
    id: row.id,
    userId: row.user_id,
    conversationId: row.conversation_id,
    toolName: row.tool_name as ToolName,
    args: stored.args ?? {},
    argsHash: stored.argsHash ?? "",
    status: fromDbStatus(row.status, row.error),
    origin: stored.origin ?? "user",
    preview: (row.preview as unknown as ToolPreview | null) ?? null,
    result: row.result,
    undo: (row.undo_payload as unknown as UndoPayload | null) ?? null,
    confirmationTokenHash: row.confirmation_token,
    confirmationExpiresAt: row.confirmation_expires_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    error: row.error,
  };
}

export class SupabaseActionLogStore implements ActionLogStore {
  /** Hash seen when the entry was looked up by token, used by the atomic claim. */
  private readonly tokenHashById = new Map<string, string>();

  constructor(
    private readonly admin: SylloClient,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async insert(entry: ActionLogEntry): Promise<void> {
    const mapped = toDbStatus(entry.status);
    const { error } = await this.admin.from("ai_action_logs").insert({
      id: entry.id,
      user_id: entry.userId,
      conversation_id: entry.conversationId,
      tool_name: entry.toolName,
      arguments: { args: entry.args, argsHash: entry.argsHash, origin: entry.origin } as unknown as Json,
      preview: entry.preview as unknown as Json,
      status: mapped.status,
      confirmation_token: entry.confirmationTokenHash,
      confirmation_expires_at: entry.confirmationExpiresAt,
      result: entry.result as Json,
      error: entry.error ?? mapped.error ?? null,
      undo_payload: entry.undo as unknown as Json,
    });
    if (error) throw new Error(`ai_action_logs.insert: ${error.message}`);
  }

  async update(id: string, userId: string, patch: Partial<Omit<ActionLogEntry, "id" | "userId">>): Promise<void> {
    const row: Record<string, unknown> = { updated_at: (patch.updatedAt ?? this.now().toISOString()) };
    if (patch.status) {
      const mapped = toDbStatus(patch.status);
      row.status = mapped.status;
      if (mapped.error && patch.error === undefined) row.error = mapped.error;
      if (patch.status === "executed") row.executed_at = row.updated_at;
      if (patch.status === "undone") row.undone_at = row.updated_at;
    }
    if (patch.error !== undefined) row.error = patch.error;
    if (patch.preview !== undefined) row.preview = patch.preview;
    if (patch.result !== undefined) row.result = patch.result;
    if (patch.undo !== undefined) row.undo_payload = patch.undo;
    if (patch.confirmationTokenHash !== undefined) row.confirmation_token = patch.confirmationTokenHash;
    if (patch.confirmationExpiresAt !== undefined) row.confirmation_expires_at = patch.confirmationExpiresAt;
    const { error } = await this.admin.from("ai_action_logs").update(row as never).eq("id", id).eq("user_id", userId);
    if (error) throw new Error(`ai_action_logs.update: ${error.message}`);
  }

  async get(id: string, userId: string): Promise<ActionLogEntry | null> {
    const { data } = await this.admin.from("ai_action_logs").select("*").eq("id", id).eq("user_id", userId).maybeSingle();
    return data ? rowToEntry(data as unknown as ActionRow) : null;
  }

  async findByConfirmationTokenHash(tokenHash: string, userId: string): Promise<ActionLogEntry | null> {
    const { data } = await this.admin.from("ai_action_logs").select("*").eq("confirmation_token", tokenHash).eq("user_id", userId).maybeSingle();
    if (!data) return null;
    this.tokenHashById.set(data.id, tokenHash);
    return rowToEntry(data as unknown as ActionRow);
  }

  /**
   * One atomic statement: UPDATE … SET status='confirmed' WHERE id AND user_id AND
   * status='previewed' AND confirmation_token=<hash> AND confirmation_expires_at > now()
   * RETURNING id. Only the first concurrent caller gets a row back.
   */
  async claimPendingConfirmation(id: string, userId: string): Promise<boolean> {
    const hash = this.tokenHashById.get(id);
    if (!hash) return false;
    const now = this.now().toISOString();
    const { data, error } = await this.admin
      .from("ai_action_logs")
      .update({ status: "confirmed", confirmed_at: now, updated_at: now })
      .eq("id", id)
      .eq("user_id", userId)
      .eq("status", "previewed")
      .eq("confirmation_token", hash)
      .gt("confirmation_expires_at", now)
      .select("id");
    return !error && Array.isArray(data) && data.length === 1;
  }
}
