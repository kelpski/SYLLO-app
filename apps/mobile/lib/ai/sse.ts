/**
 * Incremental Server-Sent-Events parser for `POST /api/v1/ai/chat`. Pure (unit-tested): feed it
 * text chunks as they arrive; it emits one JSON event per `data:` frame.
 */
export type ChatEvent =
  | { type: "conversation"; conversationId: string; title?: string }
  | { type: "text"; delta: string }
  | { type: "tool_call"; id?: string; name: string; summary?: string }
  | { type: "tool_result"; id?: string; name: string; ok?: boolean; summary?: string }
  | {
      type: "confirmation_required";
      actionId: string;
      toolName: string;
      preview: { summary: string; changes?: unknown[]; impact?: string | null };
      confirmationToken: string;
    }
  | { type: "done"; messageId?: string }
  | { type: "error"; code?: string; message?: string };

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
