import { zodTextFormat } from "openai/helpers/zod";
import { describe, expect, it } from "vitest";
import {
  documentSummarySchema,
  explanationSchema,
  flashcardsSchema,
  parsedTaskSchema,
  quizSchema,
  recommendationSchema,
  revisionPlanSchema,
  smartImportExtractionSchema,
  subtasksSchema,
  timetableSchema,
} from "../src/schemas";

const all = {
  parsed_task: parsedTaskSchema,
  smart_import: smartImportExtractionSchema,
  timetable: timetableSchema,
  flashcards: flashcardsSchema,
  quiz: quizSchema,
  revision_plan: revisionPlanSchema,
  subtasks: subtasksSchema,
  explanation: explanationSchema,
  document_summary: documentSummarySchema,
  recommendations: recommendationSchema,
};

describe("structured output schemas", () => {
  it.each(Object.entries(all))("%s converts to a strict OpenAI text format", (name, schema) => {
    const format = zodTextFormat(schema, name);
    expect(format.type).toBe("json_schema");
    expect(format.strict).toBe(true);
    const json = JSON.stringify(format.schema);
    expect(json).not.toContain('"maxLength"');
  });

  it("validates a parsed task", () => {
    const ok = parsedTaskSchema.safeParse({
      title: "PD: darbības vārdi",
      subjectName: "Latviešu valoda",
      subjectId: "s-lv",
      taskType: "test",
      dueDateText: "Piektdien",
      dueDate: "2026-12-25",
      dueTime: null,
      estimatedMinutes: null,
      topics: ["darbības vārdi"],
      textbookReferences: [],
      notes: null,
      confidence: { title: 0.9, subject: 0.95, taskType: 0.95, dueDate: 0.85, dueTime: 0, estimatedMinutes: 0 },
      missingFields: ["dueTime", "estimatedMinutes"],
      needsClarification: false,
      clarificationQuestion: null,
      language: "lv",
    });
    expect(ok.success).toBe(true);
  });

  it("rejects malformed dates and out-of-range confidence", () => {
    const bad = parsedTaskSchema.safeParse({
      title: "x",
      subjectName: null,
      subjectId: null,
      taskType: "test",
      dueDateText: null,
      dueDate: "25.12.2026",
      dueTime: "25:00",
      estimatedMinutes: null,
      topics: [],
      textbookReferences: [],
      notes: null,
      confidence: { title: 2, subject: 0, taskType: 0, dueDate: 0, dueTime: 0, estimatedMinutes: 0 },
      missingFields: [],
      needsClarification: false,
      clarificationQuestion: null,
      language: "lv",
    });
    expect(bad.success).toBe(false);
    if (!bad.success) {
      const paths = bad.error.issues.map((i) => i.path.join("."));
      expect(paths).toEqual(expect.arrayContaining(["dueDate", "dueTime", "confidence.title"]));
    }
  });

  it("validates every quiz question type", () => {
    const res = quizSchema.safeParse({
      title: "Trigonometrija",
      language: "lv",
      questions: [
        { type: "multiple_choice", prompt: "sin 30°?", topic: null, difficulty: "easy", explanation: "…", options: ["1/2", "1"], correctOptionIndexes: [0] },
        { type: "short_answer", prompt: "cos 0?", topic: null, difficulty: "easy", explanation: "…", acceptedAnswers: ["1"] },
        { type: "true_false", prompt: "tan 45° = 1", topic: null, difficulty: "easy", explanation: "…", answer: true },
        { type: "calculation", prompt: "…", topic: null, difficulty: "medium", explanation: "…", answer: 5, tolerance: 0.01, unit: "cm", workedSolution: "…" },
        { type: "matching", prompt: "…", topic: null, difficulty: "medium", explanation: "…", pairs: [{ left: "a", right: "b" }, { left: "c", right: "d" }] },
        { type: "open_ended", prompt: "…", topic: null, difficulty: "hard", explanation: "…", rubric: ["x"], sampleAnswer: "…" },
      ],
    });
    expect(res.success).toBe(true);
  });
});
