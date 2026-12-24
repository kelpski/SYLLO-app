import { describe, expect, it } from "vitest";

import { impactNotes, normalizePreview } from "../ai/sse";

describe("assistant confirmation preview", () => {
  it("keeps a well-formed server preview", () => {
    const p = normalizePreview({ summary: { key: "ai.confirmation.actions.createTask", params: { title: "Eseja" } }, changes: [{ kind: "create", entity: "task", entityId: null, label: "Eseja" }], impact: { affectedItems: 1, deletions: 0, deadlineChanges: 0, protectedCommitments: 0 } });
    expect(p.summary.key).toBe("ai.confirmation.actions.createTask");
    expect(p.changes).toHaveLength(1);
  });
  it("never yields objects/strings that would crash rendering", () => {
    const p = normalizePreview({ summary: "plain", changes: [null, { kind: "x" }], impact: "big" });
    expect(p.summary.key).toBe("ai.confirmation.description");
    expect(p.changes).toEqual([]);
    expect(p.impact.deletions).toBe(0);
  });
  it("warns about deletions, deadlines and image/imported context", () => {
    const keys = impactNotes({ deletions: 2, deadlineChanges: 1, protectedCommitments: 0, externalCalendarWrites: 0 }, ["untrusted_data_in_context"]).map((n) => n.key);
    expect(keys).toEqual(["mobile.ai.impact.deletions", "mobile.ai.impact.deadlines", "mobile.ai.impact.untrusted"]);
  });
});
