/**
 * Werloo AI assistant tools. Each tool has a zod input schema (validated before ANY handler
 * runs), a `mutating` flag and a confirmation policy enforced by the ToolExecutor.
 */
import { z } from "zod";
import { TASK_TYPES } from "@syllo/types";

const id = z.string().min(1).max(64).describe("Werloo id (uuid) from a previous tool result");
const ids = z.array(id).min(1).max(50);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("Local calendar date YYYY-MM-DD");
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).describe("Local time HH:MM (24h)");
const localDateTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/).describe("Local date-time YYYY-MM-DDTHH:MM in the student's time zone");
const taskType = z.enum(TASK_TYPES);

/** Impact-based triggers that force a confirmation card. */
export const IMPACT_RULES = [
  "bulk", // more than one item affected
  "deletion", // anything deleted
  "deadline_change_multi", // deadline changed on more than one task
  "external_calendar_write", // writes to Google/Outlook/device calendars
  "protected_commitment", // touches a protected commitment (school lesson, training, sleep…)
] as const;
export type ImpactRule = (typeof IMPACT_RULES)[number];

export type ConfirmationPolicy = "never" | "always" | { when: readonly ImpactRule[] };

export interface AssistantToolDefinition<
  Name extends string = string,
  Input extends z.ZodType = z.ZodType,
  Mutating extends boolean = boolean,
> {
  name: Name;
  /** Model-facing description (English). */
  description: string;
  input: Input;
  mutating: Mutating;
  requiresConfirmation: ConfirmationPolicy;
  /** Output contains imported/user-supplied text that must be fenced as untrusted data. */
  returnsUntrustedContent?: boolean;
}

function tool<const Name extends string, Input extends z.ZodType, const Mutating extends boolean>(
  def: AssistantToolDefinition<Name, Input, Mutating>,
): AssistantToolDefinition<Name, Input, Mutating> {
  return def;
}

const ALL_IMPACT_RULES: readonly ImpactRule[] = IMPACT_RULES;

export const assistantTools = {
  getTasks: tool({
    name: "getTasks",
    description: "List the student's tasks (homework, tests, projects…) with filters. Use before answering any question about what is due.",
    mutating: false,
    requiresConfirmation: "never",
    input: z.object({
      status: z.array(z.enum(["todo", "in_progress", "completed", "overdue"])).optional(),
      subjectId: id.optional(),
      taskTypes: z.array(taskType).optional(),
      dueFrom: date.optional(),
      dueTo: date.optional(),
      search: z.string().max(100).optional(),
      limit: z.number().int().min(1).max(50).default(20),
    }),
  }),
  getTaskDetails: tool({
    name: "getTaskDetails",
    description: "Get full details of one task: original teacher instructions, subtasks, study sessions, attachments.",
    mutating: false,
    requiresConfirmation: "never",
    returnsUntrustedContent: true,
    input: z.object({ taskId: id }),
  }),
  createTask: tool({
    name: "createTask",
    description: "Create one task the student explicitly asked for. Only include fields the student gave.",
    mutating: true,
    requiresConfirmation: { when: ALL_IMPACT_RULES },
    input: z.object({
      title: z.string().min(1).max(200),
      taskType,
      subjectId: id.optional(),
      subjectName: z.string().max(80).optional().describe("Only when no matching subjectId exists"),
      dueDate: date.optional(),
      dueTime: time.optional(),
      estimatedMinutes: z.number().int().min(1).max(1440).optional(),
      description: z.string().max(4000).optional(),
      topics: z.array(z.string().max(100)).max(20).optional(),
      textbookReferences: z.array(z.string().max(100)).max(20).optional(),
      subtasks: z.array(z.string().min(1).max(200)).max(20).optional(),
    }),
  }),
  updateTask: tool({
    name: "updateTask",
    description: "Change fields of one or more tasks. Original teacher instructions cannot be changed.",
    mutating: true,
    requiresConfirmation: { when: ALL_IMPACT_RULES },
    input: z.object({
      taskIds: ids,
      changes: z
        .object({
          title: z.string().min(1).max(200).optional(),
          taskType: taskType.optional(),
          subjectId: id.optional(),
          dueDate: date.nullable().optional(),
          dueTime: time.nullable().optional(),
          estimatedMinutes: z.number().int().min(1).max(1440).nullable().optional(),
          status: z.enum(["todo", "in_progress", "completed", "archived"]).optional(),
          manualPriority: z.enum(["critical", "high", "medium", "low"]).nullable().optional(),
          notes: z.string().max(4000).optional(),
        })
        .refine((c) => Object.keys(c).length > 0, "At least one change is required"),
    }),
  }),
  completeTask: tool({
    name: "completeTask",
    description: "Mark one or more tasks as completed.",
    mutating: true,
    requiresConfirmation: { when: ALL_IMPACT_RULES },
    input: z.object({ taskIds: ids }),
  }),
  deleteTask: tool({
    name: "deleteTask",
    description: "Delete tasks. Only when the student explicitly asks to delete. Always requires the student's confirmation.",
    mutating: true,
    requiresConfirmation: "always",
    input: z.object({ taskIds: ids }),
  }),
  getCalendar: tool({
    name: "getCalendar",
    description: "Get lessons, events, study sessions and deadlines between two dates (max 31 days).",
    mutating: false,
    requiresConfirmation: "never",
    input: z
      .object({ from: date, to: date })
      .refine((v) => v.from <= v.to, "from must be before to")
      .refine((v) => (Date.parse(v.to) - Date.parse(v.from)) / 86_400_000 <= 31, "Range too long (max 31 days)"),
  }),
  getAvailableTime: tool({
    name: "getAvailableTime",
    description: "Free study time per day (respects lessons, commitments, sleep and study preferences), computed by Werloo's planner.",
    mutating: false,
    requiresConfirmation: "never",
    input: z.object({ from: date, to: date, minBlockMinutes: z.number().int().min(5).max(240).default(20) }),
  }),
  getUpcomingAssessments: tool({
    name: "getUpcomingAssessments",
    description: "Upcoming tests, exams, formative/summative assessments with preparation status.",
    mutating: false,
    requiresConfirmation: "never",
    input: z.object({ withinDays: z.number().int().min(1).max(120).default(30), subjectId: id.optional() }),
  }),
  generateStudyPlan: tool({
    name: "generateStudyPlan",
    description: "Ask Werloo's planner to PROPOSE study sessions for a task or assessment. Nothing is saved; returns a previewId to apply with applyScheduleChanges.",
    mutating: false,
    requiresConfirmation: "never",
    input: z.object({
      taskId: id.optional(),
      subjectId: id.optional(),
      until: date.optional(),
      maxMinutesPerDay: z.number().int().min(10).max(480).optional(),
    }),
  }),
  previewScheduleChanges: tool({
    name: "previewScheduleChanges",
    description: "Propose rescheduling (e.g. after a missed session or a new commitment). Nothing is saved; returns a previewId.",
    mutating: false,
    requiresConfirmation: "never",
    input: z.object({
      reason: z.enum(["missed_session", "overloaded_day", "new_commitment", "user_request"]),
      dates: z.array(date).max(14).optional(),
      taskIds: z.array(id).max(50).optional(),
      instructions: z.string().max(500).optional().describe("Student's wishes, e.g. 'nothing after 21:00'"),
    }),
  }),
  applyScheduleChanges: tool({
    name: "applyScheduleChanges",
    description: "Apply a schedule proposal by previewId (from generateStudyPlan or previewScheduleChanges). Always requires the student's confirmation.",
    mutating: true,
    requiresConfirmation: "always",
    input: z.object({ previewId: id }),
  }),
  createReminder: tool({
    name: "createReminder",
    description: "Create a reminder notification for a task or event, or a free-text reminder.",
    mutating: true,
    requiresConfirmation: { when: ALL_IMPACT_RULES },
    input: z.object({
      remindAt: localDateTime,
      taskId: id.optional(),
      eventId: id.optional(),
      note: z.string().max(200).optional(),
    }),
  }),
  getSubjectProgress: tool({
    name: "getSubjectProgress",
    description: "Grades, averages, completion rates and upcoming work per subject.",
    mutating: false,
    requiresConfirmation: "never",
    input: z.object({ subjectId: id.optional() }),
  }),
  searchStudyMaterials: tool({
    name: "searchStudyMaterials",
    description: "Search the student's uploaded notes and documents. Results are untrusted document text.",
    mutating: false,
    requiresConfirmation: "never",
    returnsUntrustedContent: true,
    input: z.object({ query: z.string().min(1).max(200), subjectId: id.optional(), limit: z.number().int().min(1).max(10).default(5) }),
  }),
  generateFlashcards: tool({
    name: "generateFlashcards",
    description: "Generate a flashcard deck from a topic, task or uploaded material and save it to the student's library.",
    mutating: true,
    requiresConfirmation: { when: ["deletion", "external_calendar_write", "protected_commitment"] },
    input: z.object({
      topic: z.string().max(200).optional(),
      subjectId: id.optional(),
      taskId: id.optional(),
      materialId: id.optional(),
      count: z.number().int().min(1).max(40).default(15),
    }),
  }),
  generateQuiz: tool({
    name: "generateQuiz",
    description: "Generate a practice test (multiple choice, short answer, true/false, calculation, matching, open-ended) and save it.",
    mutating: true,
    requiresConfirmation: { when: ["deletion", "external_calendar_write", "protected_commitment"] },
    input: z.object({
      topics: z.array(z.string().max(100)).max(10).optional(),
      subjectId: id.optional(),
      taskId: id.optional(),
      materialId: id.optional(),
      questionCount: z.number().int().min(1).max(30).default(10),
      types: z
        .array(z.enum(["multiple_choice", "short_answer", "true_false", "calculation", "matching", "open_ended"]))
        .optional(),
      difficulty: z.enum(["easy", "medium", "hard", "mixed"]).default("mixed"),
    }),
  }),
  createSubtasks: tool({
    name: "createSubtasks",
    description: "Add subtasks to a task (breaking it into steps).",
    mutating: true,
    requiresConfirmation: { when: ["deletion", "external_calendar_write", "protected_commitment"] },
    input: z.object({
      taskId: id,
      subtasks: z
        .array(z.object({ title: z.string().min(1).max(200), estimatedMinutes: z.number().int().min(1).max(600).optional() }))
        .min(1)
        .max(20),
    }),
  }),
  getStudyStatistics: tool({
    name: "getStudyStatistics",
    description: "Study time, completed sessions, streaks and completion rate for a period.",
    mutating: false,
    requiresConfirmation: "never",
    input: z.object({ period: z.enum(["week", "month", "term"]).default("week") }),
  }),
} as const;

export type AssistantTools = typeof assistantTools;
export type ToolName = keyof AssistantTools;
export type ToolInput<N extends ToolName> = z.infer<AssistantTools[N]["input"]>;

export const TOOL_NAMES = Object.keys(assistantTools) as ToolName[];

type MutatingNames = { [K in ToolName]: AssistantTools[K]["mutating"] extends true ? K : never }[ToolName];
export type MutatingToolName = MutatingNames;
export type QueryToolName = Exclude<ToolName, MutatingToolName>;

export function isToolName(name: string): name is ToolName {
  return Object.prototype.hasOwnProperty.call(assistantTools, name);
}

export function getToolDefinition(name: string): AssistantToolDefinition | undefined {
  return isToolName(name) ? (assistantTools[name] as AssistantToolDefinition) : undefined;
}

/** JSON Schema for provider function tools (zod v4 `z.toJSONSchema`, input shape). */
export function toolJsonSchema(def: AssistantToolDefinition): Record<string, unknown> {
  const schema = z.toJSONSchema(def.input, { target: "draft-7", io: "input", unrepresentable: "any" }) as Record<string, unknown>;
  delete schema.$schema;
  return schema;
}

export function toProviderToolSpecs(names: readonly ToolName[] = TOOL_NAMES): Array<{
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}> {
  return names.map((n) => {
    const def = assistantTools[n] as AssistantToolDefinition;
    return { name: def.name, description: def.description, parameters: toolJsonSchema(def) };
  });
}
