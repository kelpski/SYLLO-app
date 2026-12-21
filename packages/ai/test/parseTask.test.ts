import { describe, expect, it } from "vitest";
import { parseTaskFromText } from "../src/parseTask";
import { FakeAiProvider } from "../src/testing";
import type { ParsedTask } from "../src/schemas/task";
import { generateQuiz, generateRevisionPlan, sanitiseQuizQuestions } from "../src/study";

const subjects = [{ id: "s-lv", name: "Latviešu valoda" }, { id: "s-math", name: "Matemātika" }];
const base = { now: "2026-12-21T10:00:00Z", timezone: "Europe/Riga", locale: "lv" as const, subjects };

describe("parseTaskFromText", () => {
  it("lexicon fallback without a provider", async () => {
    const r = await parseTaskFromText({ ...base, text: "Piektdien PD latviešu valodā par darbības vārdiem." });
    expect(r.source).toBe("lexicon");
    expect(r.task).toMatchObject({ taskType: "test", subjectId: "s-lv", dueDate: "2026-12-25", dueDateText: "Piektdien", topics: ["darbības vārdiem"] });
    expect(r.task.missingFields).toContain("estimatedMinutes");
  });

  it("normalises AI output: unknown subject ids, invalid dates, missing fields", async () => {
    const ai: ParsedTask = {
      title: " Trigonometry test ",
      subjectName: "Maths",
      subjectId: "invented-id",
      taskType: "test",
      dueDateText: "Tomorrow",
      dueDate: null,
      dueTime: null,
      estimatedMinutes: null,
      topics: ["trigonometry"],
      textbookReferences: [],
      notes: null,
      confidence: { title: 0.9, subject: 0.9, taskType: 0.9, dueDate: 0.8, dueTime: 0.5, estimatedMinutes: 0.5 },
      missingFields: [],
      needsClarification: false,
      clarificationQuestion: "unused?",
      language: "en",
    };
    const provider = new FakeAiProvider({ structured: { parsed_task: ai } });
    const r = await parseTaskFromText({ ...base, provider, text: "Tomorrow I have a maths test on trigonometry. Mail me: a@b.lv" });
    expect(r.source).toBe("ai");
    expect(r.task.subjectId).toBeNull();
    expect(r.task.title).toBe("Trigonometry test");
    expect(r.task.dueDate).toBe("2026-12-22"); // phrase matched the lexicon's resolved hint
    expect(r.task.confidence.dueTime).toBe(0);
    expect(r.task.missingFields).toEqual(expect.arrayContaining(["dueTime", "estimatedMinutes"]));
    expect(r.task.clarificationQuestion).toBeNull();
    const call = provider.structuredCalls[0]!;
    expect(call.system).toContain("2026-12-21");
    expect(call.system).toContain("s-lv: Latviešu valoda");
    expect(String(call.user)).not.toContain("a@b.lv");
  });
});

describe("study generation post-processing", () => {
  it("drops inconsistent quiz questions", () => {
    const qs = sanitiseQuizQuestions([
      { type: "multiple_choice", prompt: "a", topic: null, difficulty: "easy", explanation: "", options: ["x", "y"], correctOptionIndexes: [5] },
      { type: "true_false", prompt: "b", topic: null, difficulty: "easy", explanation: "", answer: true },
    ]);
    expect(qs.map((q) => q.prompt)).toEqual(["b"]);
  });

  it("filters quiz types and count", async () => {
    const provider = new FakeAiProvider({
      structured: {
        practice_test: {
          title: "T",
          language: "lv",
          questions: [
            { type: "true_false", prompt: "1", topic: null, difficulty: "easy", explanation: "", answer: true },
            { type: "open_ended", prompt: "2", topic: null, difficulty: "easy", explanation: "", rubric: ["r"], sampleAnswer: "s" },
            { type: "true_false", prompt: "3", topic: null, difficulty: "easy", explanation: "", answer: false },
          ],
        },
      },
    });
    const r = await generateQuiz(provider, { ...base, questionCount: 1, types: ["true_false"], topics: ["šūnas"] });
    expect(r.data.questions.map((q) => q.prompt)).toEqual(["1"]);
  });

  it("enforces revision plan constraints", async () => {
    const session = (date: string, durationMinutes: number) => ({ date, startTime: null, durationMinutes, focus: "f", topics: [], method: "active_recall", activities: [], linkedTaskId: null });
    const provider = new FakeAiProvider({
      structured: {
        revision_plan: {
          summary: "s",
          tips: [],
          assumptions: [],
          language: "lv",
          sessions: [session("2026-12-22", 30), session("2026-12-22", 30), session("2026-12-23", 30), session("2026-12-28", 30)],
        },
      },
    });
    const r = await generateRevisionPlan(provider, {
      ...base,
      assessmentDate: "2026-12-28",
      availableSlots: [
        { date: "2026-12-22", minutes: 45 },
        { date: "2026-12-23", minutes: 60 },
      ],
    });
    expect(r.data.sessions.map((s) => s.date)).toEqual(["2026-12-22", "2026-12-23"]);
  });
});
