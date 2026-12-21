/**
 * Learning insights from history. Insights are produced ONLY when enough data exists
 * (`minSamples`, default 4, within `windowDays`, default 28). Messages are supportive —
 * no streaks, no shaming; every insight carries its sample size so the UI can show "based on
 * 6 tasks".
 *
 * - underestimatedSubject / overestimatedSubject: geometric mean of actual/estimated per
 *   subject ≥ 1.2 (≤ 0.8) → "Maths takes about 25 % longer than planned".
 * - productivePeriod: completion rate of planned sessions per period (morning/afternoon/
 *   evening/night) is ≥ 15 points above the overall rate (needs 2·minSamples sessions).
 * - frequentlyPostponed: subjects with ≥ 2 tasks postponed ≥ 2 times.
 * - averageTime: average actual minutes per task type (≥ minSamples).
 * - subjectNeedsMorePrep: assessment results in a subject ≥ 1 grade point below the
 *   student's overall assessment average (≥ 2 results in the subject).
 */
import type { TaskType } from "@syllo/types";
import { addMinutes, instantToLocal } from "@syllo/utils";
import { type Message, msg } from "./types";

export interface HistoryTask {
  id: string;
  subjectId: string | null;
  type: TaskType;
  estimatedMinutes: number | null;
  actualMinutes: number | null;
  completedAt: Date | null;
  postponeCount?: number;
}

export interface HistorySession {
  id: string;
  taskId: string | null;
  start: Date;
  end: Date;
  status: "planned" | "in_progress" | "completed" | "missed" | "skipped";
}

export interface AssessmentResult {
  subjectId: string;
  /** Grade on the LV 1–10 scale. */
  grade: number;
  date?: Date;
}

export type InsightKind =
  | "underestimatedSubject"
  | "overestimatedSubject"
  | "productivePeriod"
  | "frequentlyPostponed"
  | "averageTime"
  | "subjectNeedsMorePrep";

export interface Insight {
  kind: InsightKind;
  message: Message;
  sampleSize: number;
  /** 0..1, grows with sample size. */
  confidence: number;
  subjectId?: string;
}

export interface InsightsInput {
  now: Date;
  timezone: string;
  tasks: readonly HistoryTask[];
  sessions?: readonly HistorySession[];
  assessments?: readonly AssessmentResult[];
  windowDays?: number;
  minSamples?: number;
}

const conf = (n: number, min: number) => Math.round(Math.min(1, n / (min * 3)) * 100) / 100;

export function periodOfMinutes(minutesOfDay: number): "morning" | "afternoon" | "evening" | "night" {
  if (minutesOfDay >= 6 * 60 && minutesOfDay < 12 * 60) return "morning";
  if (minutesOfDay >= 12 * 60 && minutesOfDay < 17 * 60) return "afternoon";
  if (minutesOfDay >= 17 * 60 && minutesOfDay < 21 * 60) return "evening";
  return "night";
}

export function generateInsights(input: InsightsInput): Insight[] {
  const min = input.minSamples ?? 4;
  const since = addMinutes(input.now, -(input.windowDays ?? 28) * 1440).getTime();
  const insights: Insight[] = [];
  const recent = input.tasks.filter((t) => t.completedAt && t.completedAt.getTime() >= since && t.completedAt.getTime() <= input.now.getTime());

  // Estimation accuracy per subject
  const bySubject = new Map<string, number[]>();
  for (const t of recent) {
    if (!t.subjectId || !t.estimatedMinutes || !t.actualMinutes || t.estimatedMinutes <= 0 || t.actualMinutes <= 0) continue;
    const r = Math.min(4, Math.max(0.25, t.actualMinutes / t.estimatedMinutes));
    bySubject.set(t.subjectId, [...(bySubject.get(t.subjectId) ?? []), Math.log(r)]);
  }
  for (const [subjectId, logs] of [...bySubject.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (logs.length < min) continue;
    const ratio = Math.exp(logs.reduce((s, x) => s + x, 0) / logs.length);
    if (ratio >= 1.2) {
      insights.push({
        kind: "underestimatedSubject",
        subjectId,
        sampleSize: logs.length,
        confidence: conf(logs.length, min),
        message: msg("insights.underestimatedSubject", { subjectId, percent: Math.round((ratio - 1) * 100), weeks: Math.round((input.windowDays ?? 28) / 7) }),
      });
    } else if (ratio <= 0.8) {
      insights.push({
        kind: "overestimatedSubject",
        subjectId,
        sampleSize: logs.length,
        confidence: conf(logs.length, min),
        message: msg("insights.overestimatedSubject", { subjectId, percent: Math.round((1 - ratio) * 100), weeks: Math.round((input.windowDays ?? 28) / 7) }),
      });
    }
  }

  // Productive periods
  const sessions = (input.sessions ?? []).filter(
    (s) => s.start.getTime() >= since && s.end.getTime() <= input.now.getTime() && ["completed", "missed", "skipped"].includes(s.status),
  );
  if (sessions.length >= min * 2) {
    const stats = new Map<string, { done: number; total: number }>();
    for (const s of sessions) {
      const p = periodOfMinutes(instantToLocal(s.start, input.timezone).minutesOfDay);
      const st = stats.get(p) ?? { done: 0, total: 0 };
      st.total++;
      if (s.status === "completed") st.done++;
      stats.set(p, st);
    }
    const overall = sessions.filter((s) => s.status === "completed").length / sessions.length;
    let best: { period: string; rate: number; total: number } | null = null;
    for (const [period, st] of [...stats.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
      if (st.total < min) continue;
      const rate = st.done / st.total;
      if (!best || rate > best.rate) best = { period, rate, total: st.total };
    }
    if (best && best.rate - overall >= 0.15) {
      insights.push({
        kind: "productivePeriod",
        sampleSize: best.total,
        confidence: conf(best.total, min),
        message: msg("insights.productivePeriod", { period: best.period, percent: Math.round(best.rate * 100) }),
      });
    }
  }

  // Frequently postponed
  const postponed = new Map<string, number>();
  for (const t of input.tasks) {
    if (!t.subjectId || (t.postponeCount ?? 0) < 2) continue;
    postponed.set(t.subjectId, (postponed.get(t.subjectId) ?? 0) + 1);
  }
  for (const [subjectId, count] of [...postponed.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (count < 2) continue;
    insights.push({
      kind: "frequentlyPostponed",
      subjectId,
      sampleSize: count,
      confidence: conf(count, 2),
      message: msg("insights.frequentlyPostponed", { subjectId, count }),
    });
  }

  // Average completion time per type
  const byType = new Map<string, number[]>();
  for (const t of recent) {
    if (!t.actualMinutes || t.actualMinutes <= 0) continue;
    byType.set(t.type, [...(byType.get(t.type) ?? []), t.actualMinutes]);
  }
  for (const [type, list] of [...byType.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (list.length < min) continue;
    insights.push({
      kind: "averageTime",
      sampleSize: list.length,
      confidence: conf(list.length, min),
      message: msg("insights.averageTime", { type, minutes: Math.round(list.reduce((s, x) => s + x, 0) / list.length) }),
    });
  }

  // Subjects needing more preparation
  const results = input.assessments ?? [];
  if (results.length >= min) {
    const overall = results.reduce((s, r) => s + r.grade, 0) / results.length;
    const perSubject = new Map<string, number[]>();
    for (const r of results) perSubject.set(r.subjectId, [...(perSubject.get(r.subjectId) ?? []), r.grade]);
    for (const [subjectId, gs] of [...perSubject.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
      if (gs.length < 2) continue;
      const avg = gs.reduce((s, x) => s + x, 0) / gs.length;
      if (overall - avg >= 1) {
        insights.push({
          kind: "subjectNeedsMorePrep",
          subjectId,
          sampleSize: gs.length,
          confidence: conf(gs.length, 2),
          message: msg("insights.subjectNeedsMorePrep", { subjectId }),
        });
      }
    }
  }
  return insights;
}
