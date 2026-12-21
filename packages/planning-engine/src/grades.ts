/**
 * Grades: Latvian 1–10 scale and percentages, weighted averages, simulator.
 *
 * - Averages are computed on a target scale (`lv_10` default). Percentage grades are converted
 *   with the common Latvian band table (`LV10_BANDS`, configurable): 10 ⇐ 95 %, 9 ⇐ 87 %,
 *   8 ⇐ 77 %, 7 ⇐ 67 %, 6 ⇐ 58 %, 5 ⇐ 47 %, 4 ⇐ 34 %, 3 ⇐ 21 %, 2 ⇐ 11 %, 1 ⇐ 1 %.
 *   LV10 → % uses the band midpoint.
 * - Formative ("formatīvā vērtēšana", often ieskaitīts/neieskaitīts or %) grades are EXCLUDED
 *   from the average by default (`includeFormative: false`); summative grades count.
 * - Weights: per grade (`weight`, default 1), optionally grouped into categories with their own
 *   weights: average = Σ(categoryWeight × categoryAverage) / Σ(categoryWeight of categories
 *   that have grades).
 * - Rounding: Latvian schools typically round the term/year grade to the nearest whole number
 *   with .5 rounded up (`half_up`, default for `rounded`). Configurable: none | half_up |
 *   floor | ceil. The unrounded average is always returned too.
 */
import type { GradingSystem } from "@syllo/types";

export type GradeScale = Extract<GradingSystem, "lv_10" | "percentage">;
export type GradeKind = "formative" | "summative";
export type RoundingMode = "none" | "half_up" | "floor" | "ceil";

export interface GradeEntry {
  id: string;
  value: number;
  scale: GradeScale;
  weight?: number;
  categoryId?: string | null;
  kind?: GradeKind;
  excluded?: boolean;
  termId?: string | null;
}

export interface GradeCategory {
  id: string;
  weight: number;
}

export interface GradeOptions {
  targetScale?: GradeScale;
  includeFormative?: boolean;
  categories?: readonly GradeCategory[];
  termId?: string | null;
  rounding?: RoundingMode;
  /** Decimals for the unrounded `average` (default 2). */
  decimals?: number;
  bands?: readonly LvBand[];
}

export interface LvBand {
  grade: number;
  minPercent: number;
  maxPercent: number;
}

export const LV10_BANDS: readonly LvBand[] = [
  { grade: 10, minPercent: 95, maxPercent: 100 },
  { grade: 9, minPercent: 87, maxPercent: 94.99 },
  { grade: 8, minPercent: 77, maxPercent: 86.99 },
  { grade: 7, minPercent: 67, maxPercent: 76.99 },
  { grade: 6, minPercent: 58, maxPercent: 66.99 },
  { grade: 5, minPercent: 47, maxPercent: 57.99 },
  { grade: 4, minPercent: 34, maxPercent: 46.99 },
  { grade: 3, minPercent: 21, maxPercent: 33.99 },
  { grade: 2, minPercent: 11, maxPercent: 20.99 },
  { grade: 1, minPercent: 0, maxPercent: 10.99 },
];

export const SCALE_RANGE: Record<GradeScale, { min: number; max: number }> = {
  lv_10: { min: 1, max: 10 },
  percentage: { min: 0, max: 100 },
};

export function percentageToLv10(percent: number, bands: readonly LvBand[] = LV10_BANDS): number {
  const p = Math.min(100, Math.max(0, percent));
  for (const b of [...bands].sort((a, c) => c.minPercent - a.minPercent)) if (p >= b.minPercent) return b.grade;
  return 1;
}

export function lv10ToPercentage(grade: number, bands: readonly LvBand[] = LV10_BANDS): number {
  const g = Math.round(Math.min(10, Math.max(1, grade)));
  const band = bands.find((b) => b.grade === g);
  return band ? Math.round(((band.minPercent + Math.min(100, band.maxPercent)) / 2) * 10) / 10 : g * 10;
}

export function convertGrade(value: number, from: GradeScale, to: GradeScale, bands?: readonly LvBand[]): number {
  if (from === to) return value;
  return from === "percentage" ? percentageToLv10(value, bands) : lv10ToPercentage(value, bands);
}

export function roundGrade(value: number, mode: RoundingMode = "half_up"): number {
  switch (mode) {
    case "none":
      return value;
    case "floor":
      return Math.floor(value + 1e-9);
    case "ceil":
      return Math.ceil(value - 1e-9);
    case "half_up":
      return Math.floor(value + 0.5 + 1e-9);
  }
}

export interface AverageResult {
  /** Unrounded weighted average on the target scale (rounded to `decimals`), `null` if no grades count. */
  average: number | null;
  /** Average rounded per `rounding` (term grade). */
  rounded: number | null;
  count: number;
  totalWeight: number;
  byCategory: Array<{ categoryId: string; average: number; weight: number; count: number }>;
  scale: GradeScale;
}

function countable(g: GradeEntry, o: GradeOptions): boolean {
  if (g.excluded) return false;
  if (!Number.isFinite(g.value)) return false;
  if ((g.weight ?? 1) <= 0) return false;
  if ((g.kind ?? "summative") === "formative" && !o.includeFormative) return false;
  if (o.termId !== undefined && o.termId !== null && g.termId !== o.termId) return false;
  return true;
}

function rawAverage(grades: readonly GradeEntry[], o: GradeOptions): { avg: number | null; result: Omit<AverageResult, "average" | "rounded"> } {
  const scale = o.targetScale ?? "lv_10";
  const list = grades.filter((g) => countable(g, o));
  const value = (g: GradeEntry) => convertGrade(g.value, g.scale, scale, o.bands);
  const categories = o.categories ?? [];
  if (categories.length > 0) {
    const catWeight = new Map(categories.map((c) => [c.id, c.weight] as const));
    const groups = new Map<string, GradeEntry[]>();
    for (const g of list) {
      const key = g.categoryId && catWeight.has(g.categoryId) ? g.categoryId : "__uncategorised";
      groups.set(key, [...(groups.get(key) ?? []), g]);
    }
    const byCategory: AverageResult["byCategory"] = [];
    let num = 0;
    let den = 0;
    for (const [id, gs] of [...groups.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
      const w = gs.reduce((s, g) => s + (g.weight ?? 1), 0);
      const avg = gs.reduce((s, g) => s + value(g) * (g.weight ?? 1), 0) / w;
      const cw = catWeight.get(id) ?? 0;
      byCategory.push({ categoryId: id, average: avg, weight: cw, count: gs.length });
      if (cw > 0) {
        num += cw * avg;
        den += cw;
      }
    }
    return { avg: den > 0 ? num / den : null, result: { count: list.length, totalWeight: den, byCategory, scale } };
  }
  const w = list.reduce((s, g) => s + (g.weight ?? 1), 0);
  const avg = w > 0 ? list.reduce((s, g) => s + value(g) * (g.weight ?? 1), 0) / w : null;
  return { avg, result: { count: list.length, totalWeight: w, byCategory: [], scale } };
}

export function weightedAverage(grades: readonly GradeEntry[], options: GradeOptions = {}): AverageResult {
  const { avg, result } = rawAverage(grades, options);
  const decimals = options.decimals ?? 2;
  const f = 10 ** decimals;
  return {
    ...result,
    byCategory: result.byCategory.map((c) => ({ ...c, average: Math.round(c.average * f) / f })),
    average: avg === null ? null : Math.round(avg * f) / f,
    rounded: avg === null ? null : roundGrade(avg, options.rounding ?? "half_up"),
  };
}

export interface SimulationResult {
  current: AverageResult;
  projected: AverageResult;
  /** projected.average − current.average (null when either is null). */
  delta: number | null;
}

/** Projected average if the hypothetical grades were added. */
export function simulateAverage(
  grades: readonly GradeEntry[],
  hypothetical: readonly GradeEntry[],
  options: GradeOptions = {},
): SimulationResult {
  const current = weightedAverage(grades, options);
  const projected = weightedAverage([...grades, ...hypothetical], options);
  return {
    current,
    projected,
    delta:
      current.average === null || projected.average === null
        ? null
        : Math.round((projected.average - current.average) * 100) / 100,
  };
}

export interface UpcomingAssessment {
  weight?: number;
  categoryId?: string | null;
  kind?: GradeKind;
}

export interface RequiredGradeResult {
  /** Minimum grade needed on EACH upcoming assessment, on the target scale; `null` if impossible. */
  requiredGrade: number | null;
  achievable: boolean;
  alreadyAchieved: boolean;
}

/**
 * Minimum equal grade on every upcoming assessment so that the (rounded, unless
 * `targetIsRounded: false`) average reaches `target`. Returns `requiredGrade: null` when even
 * the maximum grade is not enough. LV-10 results are whole grades; percentages are rounded up
 * to whole percent.
 */
export function requiredGradeForTarget(
  target: number,
  grades: readonly GradeEntry[],
  upcoming: readonly UpcomingAssessment[],
  options: GradeOptions & { targetIsRounded?: boolean } = {},
): RequiredGradeResult {
  const scale = options.targetScale ?? "lv_10";
  const { min, max } = SCALE_RANGE[scale];
  const rounding = options.rounding ?? "half_up";
  const meets = (avg: number | null) => {
    if (avg === null) return false;
    const v = options.targetIsRounded === false ? avg : roundGrade(avg, rounding);
    return v >= target - 1e-9;
  };
  const withGrade = (x: number) =>
    rawAverage(
      [
        ...grades,
        ...upcoming.map((u, i) => ({
          id: `__upcoming_${i}`,
          value: x,
          scale,
          weight: u.weight ?? 1,
          categoryId: u.categoryId ?? null,
          kind: u.kind ?? "summative",
          termId: options.termId ?? null,
        })),
      ],
      options,
    ).avg;
  const counting = upcoming.filter((u) => (u.kind ?? "summative") === "summative" || options.includeFormative);
  if (counting.length === 0) {
    const ok = meets(rawAverage(grades, options).avg);
    return { requiredGrade: ok ? min : null, achievable: ok, alreadyAchieved: ok };
  }
  if (!meets(withGrade(max))) return { requiredGrade: null, achievable: false, alreadyAchieved: false };
  if (meets(withGrade(min))) return { requiredGrade: min, achievable: true, alreadyAchieved: true };
  // Monotone in x → integer search over the scale
  let lo = min;
  let hi = max;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (meets(withGrade(mid))) hi = mid;
    else lo = mid;
  }
  return { requiredGrade: hi, achievable: true, alreadyAchieved: false };
}

export interface AssessmentImpactRow {
  grade: number;
  projectedAverage: number | null;
  projectedRounded: number | null;
  delta: number | null;
}

/** Effect of one upcoming assessment: projected average for each possible grade (LV 1–10, or %, step 10). */
export function assessmentImpact(
  grades: readonly GradeEntry[],
  upcoming: UpcomingAssessment,
  options: GradeOptions = {},
): AssessmentImpactRow[] {
  const scale = options.targetScale ?? "lv_10";
  const values = scale === "lv_10" ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] : [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
  return values.map((grade) => {
    const sim = simulateAverage(
      grades,
      [{ id: "__impact", value: grade, scale, weight: upcoming.weight ?? 1, categoryId: upcoming.categoryId ?? null, kind: upcoming.kind ?? "summative", termId: options.termId ?? null }],
      options,
    );
    return { grade, projectedAverage: sim.projected.average, projectedRounded: sim.projected.rounded, delta: sim.delta };
  });
}
