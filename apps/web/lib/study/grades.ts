/**
 * Grade helpers: rows → engine entries, category conventions, exclusions and trends.
 * Calculations themselves live in @syllo/planning-engine (weightedAverage, simulateAverage…).
 */
import type { GradeRow, GradeWeightRow } from "@syllo/database";
import { convertGrade, type GradeCategory, type GradeEntry, type GradeKind, type GradeScale } from "@syllo/planning-engine";

/** Preset categories (task_type values, as the grade_weights column comment suggests). */
export const GRADE_CATEGORIES = ["summative_assessment", "formative_assessment", "test", "exam", "homework", "project", "oral"] as const;

export const FORMATIVE_CATEGORY = "formative_assessment";

export function gradeKind(category: string | null | undefined): GradeKind {
  if (!category) return "summative";
  const c = category.toLowerCase();
  return c === FORMATIVE_CATEGORY || c === "formative" || c.startsWith("format") ? "formative" : "summative";
}

export const isNumericScale = (s: string): s is GradeScale => s === "lv_10" || s === "percentage";

/** Grades that count numerically (lv_10 or percentage with a value). Others are shown, not averaged. */
export function toEntries(grades: readonly GradeRow[], excluded: ReadonlySet<string> = new Set()): GradeEntry[] {
  const out: GradeEntry[] = [];
  for (const g of grades) {
    if (!isNumericScale(g.grading_system) || g.value === null) continue;
    const value = g.grading_system === "percentage" && g.max_value && g.max_value !== 100 ? (Number(g.value) / Number(g.max_value)) * 100 : Number(g.value);
    out.push({
      id: g.id,
      value,
      scale: g.grading_system,
      weight: g.weight === null ? 1 : Number(g.weight),
      categoryId: g.category,
      kind: gradeKind(g.category),
      excluded: excluded.has(g.id),
      termId: g.term_id,
    });
  }
  return out;
}

/** Category weights for one subject (and term, when set). */
export function categoriesFor(weights: readonly GradeWeightRow[], subjectId: string, termId: string | null): GradeCategory[] {
  const forSubject = weights.filter((w) => w.subject_id === subjectId);
  const termSpecific = termId ? forSubject.filter((w) => w.term_id === termId) : [];
  const chosen = termSpecific.length ? termSpecific : forSubject.filter((w) => w.term_id === null);
  return chosen.map((w) => ({ id: w.category, weight: Number(w.weight) }));
}

export interface GradeTrendPoint {
  date: string;
  /** Grade on the LV 1–10 scale. */
  value: number;
  /** Running (unweighted) average up to and including this date. */
  runningAverage: number;
}

/** Chronological LV-10 grade points (summative, not excluded, not predicted). */
export function gradeTrend(grades: readonly GradeRow[], excluded: ReadonlySet<string> = new Set()): GradeTrendPoint[] {
  const entries = grades
    .filter((g) => !g.is_predicted && !excluded.has(g.id) && gradeKind(g.category) === "summative")
    .map((g) => ({ g, e: toEntries([g])[0] }))
    .filter((x): x is { g: GradeRow; e: GradeEntry } => Boolean(x.e))
    .sort((a, b) => (a.g.graded_on < b.g.graded_on ? -1 : a.g.graded_on > b.g.graded_on ? 1 : a.g.created_at < b.g.created_at ? -1 : 1));
  let sum = 0;
  return entries.map(({ g, e }, i) => {
    const v = convertGrade(e.value, e.scale, "lv_10");
    sum += v;
    return { date: g.graded_on, value: Math.round(v * 100) / 100, runningAverage: Math.round((sum / (i + 1)) * 100) / 100 };
  });
}

export const EXCLUDED_STORAGE_KEY = (userId: string) => `syllo.grades.excluded.${userId}`;

export function parseExcluded(raw: string | null): Set<string> {
  if (!raw) return new Set();
  try {
    const v: unknown = JSON.parse(raw);
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}

/** Validates a manual grade value for its scale. Returns an error key or null. */
export function validateGradeValue(scale: string, value: number | null, raw: string | null): string | null {
  if (scale === "lv_10") {
    if (value === null || !Number.isFinite(value)) return "grades.errors.valueRequired";
    if (value < 1 || value > 10) return "grades.errors.lv10Range";
    return null;
  }
  if (scale === "percentage") {
    if (value === null || !Number.isFinite(value)) return "grades.errors.valueRequired";
    if (value < 0 || value > 100) return "grades.errors.percentRange";
    return null;
  }
  return raw && raw.trim() ? null : "grades.errors.valueRequired";
}
