/** Server-side NL parse (`POST /api/v1/tasks/parse`). */
import type { TaskType } from "@syllo/types";

import { api } from "../api";
import type { TaskDraft } from "./parse";

type ServerDraft = Record<string, unknown>;

function pick<T>(d: ServerDraft, ...keys: string[]): T | null {
  for (const k of keys) if (d[k] !== undefined && d[k] !== null) return d[k] as T;
  return null;
}

/** Server parse; throws ApiError (offline / unavailable / requires_configuration) for fallbacks. */
export async function parseWithServer(text: string): Promise<TaskDraft> {
  const r = await api.post<{ draft: ServerDraft; usedAi: boolean }>("/tasks/parse", { text });
  const d = r.draft ?? {};
  return {
    title: pick<string>(d, "title") ?? text.trim(),
    dueDate: pick<string>(d, "due_date", "dueDate"),
    dueTime: pick<string>(d, "due_time", "dueTime"),
    estimatedMinutes: pick<number>(d, "estimated_minutes", "estimatedMinutes"),
    subjectId: pick<string>(d, "subject_id", "subjectId"),
    taskType: (pick<TaskType>(d, "task_type", "taskType") ?? "homework") as TaskType,
    origin: r.usedAi ? "ai" : "server",
  };
}
