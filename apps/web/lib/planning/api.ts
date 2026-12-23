"use client";

import { resolveEngineParams } from "@syllo/i18n";
import { useQueryClient, useMutation } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { api } from "@/lib/api/client";
import { useQuery, useSubjects, useTasks } from "@/lib/data/queries";
import { useLocale, useT } from "@/lib/i18n/client";

export interface EngineMessage {
  key: string;
  params?: Record<string, string | number>;
}

export interface SerializedProposal {
  moves: Array<{ sessionId: string; taskId: string | null; from: { start: string; end: string }; to: { start: string; end: string } }>;
  creates: Array<{ sessionId: string; taskId: string | null; start: string; end: string; kind: "work" | "revision" }>;
  removals: Array<{ sessionId: string; taskId: string | null; start: string; end: string; kind: "work" | "revision" }>;
  unchanged: string[];
  explanation: EngineMessage[];
  impact: { deadlinesAtRisk: Array<{ taskId: string; shortfallMinutes: number; deadline: string | null }>; minutesMoved: number };
  unschedulable: Array<{ taskId: string; shortfallMinutes: number; reason: EngineMessage }>;
  isEmpty: boolean;
}

export interface ProposalResponse {
  proposalId: string;
  proposal: SerializedProposal;
  acceptedAt?: string | null;
  undoneAt?: string | null;
}

export interface ApplyResponse {
  applied: { moved: number; created: number; removed: number; skipped: Array<{ sessionId: string; reason: string }> };
}

export interface TodayPlan {
  date: string;
  summary: {
    totalCount: number;
    completedCount: number;
    remainingCount: number;
    remainingMinutes: number;
    plannedMinutesToday: number;
    progressPercent: number;
    headline: EngineMessage;
    nextAction: { kind: string; taskId: string | null; sessionId: string | null; message: EngineMessage };
  };
  recommendation: { taskId: string; minutes: number; eventId: string | null; message: EngineMessage } | null;
  prediction: { totalMinutes: number; finishAt: string | null; fitsToday: boolean; overflowMinutes: number; freeAfterMinutes: number; breaks: number; message: EngineMessage };
  topPriorities: Array<{ taskId: string; level: string; score: number; reasons: EngineMessage[] }>;
  nextLesson: { id: string; subjectId: string | null; start: string; end: string } | null;
}

export interface WorkloadDay {
  date: string;
  plannedMinutes: number;
  capMinutes: number;
  freeMinutes: number;
  freeTimeEstimateMinutes: number;
  pressure: "low" | "normal" | "high" | "overloaded";
  assessmentsNextDay: number;
  deadlinesCount: number;
  bySubject: Record<string, number>;
  message: EngineMessage | null;
}

export interface WorkloadResponse {
  days: WorkloadDay[];
  highPressureDays: string[];
  totalPlannedMinutes: number;
  suggestions: Array<{ sessionId: string; reason?: EngineMessage }>;
}

export interface FreeTimeResponse {
  minutes: number;
  recommendations: Array<{ taskId: string; subtaskIds: string[]; minutes: number; kind: "complete" | "subtask" | "partial"; reason: EngineMessage }>;
}

export interface BackpackResponse {
  date: string;
  items: Array<{ item: EngineMessage; label: string | null; reasons: EngineMessage[]; subjectIds: string[]; taskIds: string[] }>;
}

export const planningKeys = {
  today: ["planning", "today"] as const,
  workload: (from: string, to: string) => ["planning", "workload", from, to] as const,
  freeTime: (minutes: number) => ["planning", "free-time", minutes] as const,
  backpack: (date: string | null) => ["planning", "backpack", date] as const,
  proposal: (id: string) => ["planning", "proposal", id] as const,
};

export function useTodayPlan() {
  return useQuery({ queryKey: planningKeys.today, queryFn: () => api.get<TodayPlan>("/api/v1/planning/today"), staleTime: 60_000 });
}

export function useWorkload(from: string, to: string, enabled = true) {
  return useQuery({ queryKey: planningKeys.workload(from, to), queryFn: () => api.get<WorkloadResponse>(`/api/v1/planning/workload?from=${from}&to=${to}`), enabled, staleTime: 60_000 });
}

export function useFreeTime(minutes: number | null) {
  return useQuery({ queryKey: planningKeys.freeTime(minutes ?? 0), queryFn: () => api.get<FreeTimeResponse>(`/api/v1/planning/free-time?minutes=${minutes}`), enabled: minutes !== null });
}

export function useBackpack(date: string | null) {
  return useQuery({ queryKey: planningKeys.backpack(date), queryFn: () => api.get<BackpackResponse>(`/api/v1/planning/backpack${date ? `?date=${date}` : ""}`) });
}

/** Proposal lifecycle: create → (review) → apply (all or a selection) → undo. */
export function useProposalActions() {
  const qc = useQueryClient();
  const refresh = useCallback(() => Promise.all(["calendar", "planning", "tasks"].map((k) => qc.invalidateQueries({ queryKey: [k] }))), [qc]);
  const create = useMutation({ mutationFn: (input: { trigger?: string; horizonDays?: number; recovery?: boolean }) => (input.recovery ? api.post<ProposalResponse>("/api/v1/planning/recovery") : api.post<ProposalResponse>("/api/v1/planning/proposals", { trigger: input.trigger ?? "manual", ...(input.horizonDays ? { horizonDays: input.horizonDays } : {}) })) });
  const apply = useMutation({ mutationFn: (input: { id: string; selection?: string[] }) => api.post<ApplyResponse>(`/api/v1/planning/proposals/${input.id}/apply`, input.selection ? { selection: input.selection } : {}), onSuccess: () => void refresh() });
  const undo = useMutation({ mutationFn: (id: string) => api.post<{ restored: number }>(`/api/v1/planning/proposals/${id}/undo`), onSuccess: () => void refresh() });
  return { create, apply, undo };
}

/**
 * Turns engine messages (`{key, params}` with taskId/subjectId/date params) into text in the
 * student's language, resolving ids to the student's own task and subject names.
 */
export function useEngineText() {
  const t = useT();
  const locale = useLocale();
  const subjects = useSubjects(true);
  const tasks = useTasks("all", { limit: 500 });
  const names = useMemo(() => {
    const subject = new Map((subjects.data ?? []).map((s) => [s.id, s.name] as const));
    const task = new Map((tasks.data ?? []).map((x) => [x.id, x.title] as const));
    return { subject, task };
  }, [subjects.data, tasks.data]);
  const resolve = useCallback(
    (kind: string, id: string) => (kind === "subject" ? names.subject.get(id) : kind === "task" ? names.task.get(id) : undefined),
    [names],
  );
  const text = useCallback(
    (m: EngineMessage | null | undefined) => {
      if (!m) return "";
      const params = resolveEngineParams(locale, m.params ?? {}, resolve, { fallbackName: t("common.unknownItem") });
      return t(m.key, params as Record<string, string | number>);
    },
    [locale, resolve, t],
  );
  return { text, taskName: (id: string | null | undefined) => (id ? names.task.get(id) ?? null : null), subjectName: (id: string | null | undefined) => (id ? names.subject.get(id) ?? null : null), tasks: tasks.data ?? [], subjects: subjects.data ?? [] };
}
