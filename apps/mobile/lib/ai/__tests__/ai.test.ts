import { describe, expect, it } from "vitest";

import { parseMarkdown } from "../markdown";
import { createSseParser, type ChatEvent } from "../sse";

describe("SSE parser", () => {
  it("handles frames split across chunks and ignores keep-alives", () => {
    const events: ChatEvent[] = [];
    const p = createSseParser((e) => events.push(e));
    p.push('data: {"type":"conversation","conversationId":"c1"}\n\n: ping\n\ndata: {"type":"te');
    p.push('xt","delta":"Sveiki"}\n\ndata: {"type":"confirmation_required","actionId":"a","toolName":"create_task","preview":{"summary":"Izveidot"},"confirmationToken":"tok"}\n\n');
    p.push('data: {"type":"done"}');
    p.end();
    expect(events.map((e) => e.type)).toEqual(["conversation", "text", "confirmation_required", "done"]);
    expect(events[1]).toEqual({ type: "text", delta: "Sveiki" });
  });
});

describe("markdown", () => {
  it("parses headings, lists, code and inline styles", () => {
    const blocks = parseMarkdown("## Plāns\n1. **Matemātika** — 30 min\n- lasīt `5. nod.`\n\n```\nx = 2\n```\nBeigas *šodien*");
    expect(blocks.map((b) => b.kind)).toEqual(["heading", "bullet", "bullet", "code", "paragraph"]);
    expect(blocks[1]).toMatchObject({ ordinal: 1, inline: [{ text: "Matemātika", bold: true }, { text: " — 30 min" }] });
    expect(blocks[4]).toMatchObject({ inline: [{ text: "Beigas " }, { text: "šodien", italic: true }] });
  });
});
