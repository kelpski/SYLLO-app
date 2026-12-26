// Mirror of the @syllo/api ChatStreamEvent contract, as seen by the web client.

export interface MessageRef {
  key: string;
  params?: Record<string, string | number>;
}
export interface PreviewChange {
  kind: "create" | "update" | "delete" | "move" | "complete";
  entity: string;
  entityId: string | null;
  label: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
}
export type StreamEvent =
  | { type: "conversation"; conversationId: string; title: string | null; created: boolean }
  | { type: "text"; delta: string }
  | { type: "tool_call"; callId: string; toolName: string }
  | { type: "tool_result"; callId: string; toolName: string; status: string; summary: MessageRef | null; actionId: string | null; undoAvailable: boolean }
  | {
      type: "confirmation_required";
      callId: string;
      actionId: string;
      toolName: string;
      preview: { summary: MessageRef; changes: PreviewChange[]; impact: { affectedItems: number; deletions: number; deadlineChanges: number; protectedCommitments: number } };
      confirmationToken: string;
      expiresAt: string;
    }
  | { type: "done"; messageId: string | null; text: string; stopReason: string }
  | { type: "error"; code: string; messageKey: string; retryable: boolean };

export interface ToolActivity {
  callId: string;
  toolName: string;
  status: "running" | string;
  summary: MessageRef | null;
  actionId: string | null;
  undoAvailable: boolean;
}
export interface Confirmation {
  actionId: string;
  toolName: string;
  preview: Extract<StreamEvent, { type: "confirmation_required" }>["preview"];
  token: string;
  expiresAt: string;
  state: "pending" | "confirming" | "done" | "declined" | "failed";
  error?: string;
}
export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  attachments?: Attachment[];
  tools?: ToolActivity[];
  confirmations?: Confirmation[];
  error?: string;
  /** Free plan quota reached → upgrade card instead of an error. */
  limitReached?: boolean;
  streaming?: boolean;
}
export interface Attachment {
  storagePath: string;
  mimeType: string;
  name: string;
}
export interface Conversation {
  id: string;
  title: string | null;
  last_message_at: string | null;
}
export interface DocumentRow {
  id: string;
  title: string;
  storage_path: string | null;
  mime_type: string | null;
  processing_status: string;
}

export const SUGGESTED = ["planToday", "planWeek", "addHomework", "freeTime", "explainTopic", "quizMe", "prepareTest", "summarise"] as const;
export const ATTACH_TYPES = ["image/png", "image/jpeg", "image/webp", "image/heic", "text/plain", "text/markdown"];
export const MAX_ATTACH_BYTES = 10 * 1024 * 1024;
export const MAX_ATTACHMENTS = 4;

export const convKey = (search: string) => ["ai-conversations", search] as const;
