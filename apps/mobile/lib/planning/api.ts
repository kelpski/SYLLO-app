/**
 * Server planning endpoints (`/api/v1/planning/*`, docs/architecture/api.md). Used for
 * rescheduling proposals, which must be applied server-side so every device sees one plan.
 * Errors surface as `ApiError` with `requires_configuration` / `unavailable` / `offline` codes
 * so screens can show honest states.
 */
import { api } from "../api";
import { invalidate } from "../data/queryBus";

export { recalcDelayMs } from "./recalcDelay";

export interface ProposalChange {
  kind: "move" | "create" | "remove";
  sessionId: string | null;
  taskId: string | null;
  title?: string | null;
  from?: { start: string; end: string } | null;
  to?: { start: string; end: string } | null;
}

export interface PlanningProposal {
  moves?: { sessionId: string; taskId: string | null; from: { start: string; end: string }; to: { start: string; end: string } }[];
  creates?: { id: string; taskId: string | null; start: string; end: string }[];
  removals?: { id: string; taskId: string | null; start: string; end: string }[];
  explanation?: { key: string; params?: Record<string, string | number> }[];
  impact?: Record<string, unknown>;
  conflicts?: unknown[];
}

export type ProposalTrigger = "manual" | "missed_session" | "new_task" | "new_event" | "overload" | "recovery";

export function requestProposal(trigger: ProposalTrigger, horizonDays = 7) {
  return api.post<{ proposalId: string; proposal: PlanningProposal }>("/planning/proposals", { trigger, horizonDays });
}

export async function applyProposal(id: string) {
  const r = await api.post<unknown>(`/planning/proposals/${encodeURIComponent(id)}/apply`);
  invalidate("sessions", "tasks");
  return r;
}

export async function undoProposal(id: string) {
  const r = await api.post<unknown>(`/planning/proposals/${encodeURIComponent(id)}/undo`);
  invalidate("sessions", "tasks");
  return r;
}

/** `{ updated, total, nextChangeAt }` (packages/api planning/service.ts). */
export interface RecalculateResult {
  updated: number;
  total: number;
  nextChangeAt: string | null;
}

export async function recalculate(): Promise<RecalculateResult> {
  const r = await api.post<Partial<RecalculateResult> | null>("/planning/recalculate");
  invalidate("tasks", "sessions");
  return { updated: r?.updated ?? 0, total: r?.total ?? 0, nextChangeAt: typeof r?.nextChangeAt === "string" ? r.nextChangeAt : null };
}


export const planningApi = {
  workload: () => api.get<unknown>("/planning/workload"),
  freeTime: (minutes: number) => api.get<unknown>("/planning/free-time", { query: { minutes } }),
  recovery: () => api.post<unknown>("/planning/recovery"),
  backpack: (date: string) => api.get<unknown>("/planning/backpack", { query: { date } }),
};
