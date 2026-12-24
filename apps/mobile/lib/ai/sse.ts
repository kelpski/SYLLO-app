/**
 * Incremental Server-Sent-Events parser for `POST /api/v1/ai/chat`. Pure (unit-tested): feed it
 * text chunks as they arrive; it emits one JSON event per `data:` frame.
 */
/** i18n key + params, rendered with `t(key, params)` (mirrors `@syllo/ai` MessageRef). */
export interface MessageRef {
  key: string;
  params?: Record<string, string | number>;
}

export interface PreviewChange {
  kind: "create" | "update" | "delete" | "move" | "complete";
  entity: string;
  entityId: string | null;
  /** User data (task title…), shown as-is. */
  label: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
}

export interface PreviewImpact {
  affectedItems: number;
  deletions: number;
  deadlineChanges: number;
  externalCalendarWrites?: number;
  protectedCommitments: number;
}

/** Mirrors `ChatStreamEvent` in packages/api/src/ai/chat.ts. */
export type ChatEvent =
  | { type: "conversation"; conversationId: string; title: string | null; created?: boolean }
  | { type: "text"; delta: string }
  | { type: "tool_call"; callId: string; toolName: string }
  | { type: "tool_result"; callId: string; toolName: string; status: string; summary: MessageRef | null; actionId: string | null; undoAvailable: boolean }
  | {
      type: "confirmation_required";
      callId: string;
      actionId: string;
      toolName: string;
      preview: { summary: MessageRef; changes: PreviewChange[]; impact: PreviewImpact };
      reasons: string[];
      confirmationToken: string;
      expiresAt: string;
    }
  | { type: "done"; messageId: string | null; text?: string; stopReason?: string }
  | { type: "error"; code: string; messageKey: string; retryable?: boolean };

/** Warning lines for a confirmation card (pure; keys are in the mobile catalogue). */
export function impactNotes(impact: Partial<PreviewImpact> | null | undefined, reasons: readonly string[] = []): { key: string; params?: Record<string, number> }[] {
  const out: { key: string; params?: Record<string, number> }[] = [];
  if (impact?.deletions) out.push({ key: "mobile.ai.impact.deletions", params: { count: impact.deletions } });
  if (impact?.deadlineChanges) out.push({ key: "mobile.ai.impact.deadlines", params: { count: impact.deadlineChanges } });
  if (impact?.protectedCommitments) out.push({ key: "mobile.ai.impact.protected", params: { count: impact.protectedCommitments } });
  if (impact?.externalCalendarWrites) out.push({ key: "mobile.ai.impact.calendar", params: { count: impact.externalCalendarWrites } });
  if (reasons.includes("untrusted_data_in_context")) out.push({ key: "mobile.ai.impact.untrusted" });
  return out;
}

/** Normalises a preview from an older/partial server so the card never renders an object. */
export function normalizePreview(p: unknown): { summary: MessageRef; changes: PreviewChange[]; impact: PreviewImpact } {
  const o = (p && typeof p === "object" ? p : {}) as Record<string, unknown>;
  const s = o.summary;
  const summary: MessageRef = s && typeof s === "object" && typeof (s as MessageRef).key === "string" ? (s as MessageRef) : { key: "ai.confirmation.description" };
  const changes = Array.isArray(o.changes) ? (o.changes.filter((c) => c && typeof c === "object" && typeof (c as PreviewChange).label === "string") as PreviewChange[]) : [];
  const i = (o.impact && typeof o.impact === "object" ? o.impact : {}) as Partial<PreviewImpact>;
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  return { summary, changes, impact: { affectedItems: n(i.affectedItems), deletions: n(i.deletions), deadlineChanges: n(i.deadlineChanges), externalCalendarWrites: n(i.externalCalendarWrites), protectedCommitments: n(i.protectedCommitments) } };
}

export function createSseParser(onEvent: (e: ChatEvent) => void) {
  let buffer = "";
  return {
    push(chunk: string) {
      buffer += chunk.replace(/\r\n/g, "\n");
      let idx: number;
      while ((idx = buffer.indexOf("\n\n")) >= 0) {
        const frame = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        const data = frame
          .split("\n")
          .filter((l) => l.startsWith("data:"))
          .map((l) => l.slice(5).replace(/^ /, ""))
          .join("\n");
        if (!data || data === "[DONE]") continue;
        try {
          const parsed = JSON.parse(data) as ChatEvent;
          if (parsed && typeof parsed === "object" && "type" in parsed) onEvent(parsed);
        } catch {
          // ignore malformed frames (keep-alives, comments)
        }
      }
    },
    /** Flush a trailing frame without the final blank line. */
    end() {
      if (buffer.trim()) this.push("\n\n");
    },
  };
}
