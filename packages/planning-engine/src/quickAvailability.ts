/**
 * Quick availability: "I have 25 free minutes — what should I do?"
 *
 * Walks tasks in priority order and fills the free minutes greedily:
 * 1. a task whose whole remaining work fits → `complete`;
 * 2. otherwise incomplete subtasks that fit (smallest-first after priority) → `subtask`;
 * 3. otherwise, if at least `minPartialMinutes` are left, partial progress on a large task →
 *    `partial` (with the minutes that will remain afterwards).
 * Tasks that are blocked by unfinished prerequisites are skipped.
 */
import { remainingWorkMinutes } from "./durations";
import { type PriorityConfig, type PriorityResult, computePriorities } from "./priority";
import { type EngineTask, type Message, msg } from "./types";

export interface QuickRecommendation {
  taskId: string;
  subtaskIds: string[];
  minutes: number;
  kind: "complete" | "subtask" | "partial";
  reason: Message;
  priority: PriorityResult;
}

export interface QuickAvailabilityInput {
  freeMinutes: number;
  tasks: readonly EngineTask[];
  now: Date;
  timezone: string;
  /** Precomputed priorities (otherwise computed here). */
  priorities?: readonly PriorityResult[];
  maxRecommendations?: number;
  minPartialMinutes?: number;
  priorityConfig?: Partial<PriorityConfig>;
}

export function recommendForFreeTime(input: QuickAvailabilityInput): QuickRecommendation[] {
  const max = input.maxRecommendations ?? 3;
  const minPartial = input.minPartialMinutes ?? 15;
  const priorities =
    input.priorities ?? computePriorities(input.tasks, { now: input.now, timezone: input.timezone }, { config: input.priorityConfig });
  const taskById = new Map(input.tasks.map((t) => [t.id, t] as const));
  let left = Math.floor(input.freeMinutes);
  const out: QuickRecommendation[] = [];
  for (const p of priorities) {
    if (out.length >= max || left < 5) break;
    const task = taskById.get(p.taskId);
    if (!task || p.isBlocked) continue;
    const remaining = remainingWorkMinutes(task);
    if (remaining <= left) {
      out.push({
        taskId: task.id,
        subtaskIds: [],
        minutes: remaining,
        kind: "complete",
        reason: msg("quick.reason.fitsCompletely", { minutes: remaining }),
        priority: p,
      });
      left -= remaining;
      continue;
    }
    const subs = (task.subtasks ?? [])
      .filter((s) => !s.completed && s.estimatedMinutes && s.estimatedMinutes > 0)
      .map((s, idx) => ({ s, idx }));
    const chosen: string[] = [];
    let subMinutes = 0;
    for (const { s } of subs) {
      // keep the student's subtask order; take each one that still fits
      if (subMinutes + s.estimatedMinutes! <= left) {
        chosen.push(s.id);
        subMinutes += s.estimatedMinutes!;
      }
    }
    if (chosen.length > 0) {
      out.push({
        taskId: task.id,
        subtaskIds: chosen,
        minutes: subMinutes,
        kind: "subtask",
        reason: msg("quick.reason.subtasksFit", { count: chosen.length, minutes: subMinutes }),
        priority: p,
      });
      left -= subMinutes;
      continue;
    }
    if (left >= minPartial) {
      out.push({
        taskId: task.id,
        subtaskIds: [],
        minutes: left,
        kind: "partial",
        reason: msg("quick.reason.partialProgress", { minutes: left, remainingAfter: remaining - left }),
        priority: p,
      });
      left = 0;
    }
  }
  return out;
}
