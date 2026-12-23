import { weightedAverage } from "@syllo/planning-engine";
import { z } from "zod";
import { createHandler } from "@/lib/api/server";
import { categoriesFor, toEntries } from "@/lib/study/grades";

export const dynamic = "force-dynamic";

const query = z.object({
  termId: z.uuid().optional(),
  includeFormative: z.enum(["true", "false"]).default("false"),
  /** Grade ids the student excluded (kept on their device). */
  exclude: z.union([z.uuid(), z.array(z.uuid())]).optional(),
});

/** Official averages per subject (simulated grades are never included). */
export const GET = createHandler({
  name: "grades.summary",
  auth: "user",
  schema: query,
  rateLimit: { limit: 120, windowMs: 60_000 },
  handler: async ({ input, supabase }) => {
    let q = supabase.from("grades").select("*").eq("is_predicted", false);
    if (input.termId) q = q.eq("term_id", input.termId);
    const [grades, weights] = await Promise.all([q.limit(5000), supabase.from("grade_weights").select("*")]);
    const excluded = new Set(input.exclude === undefined ? [] : Array.isArray(input.exclude) ? input.exclude : [input.exclude]);
    const rows = grades.data ?? [];
    const subjects = [...new Set(rows.map((g) => g.subject_id))];
    return {
      subjects: subjects.map((subjectId) => {
        const entries = toEntries(rows.filter((g) => g.subject_id === subjectId), excluded);
        const categories = categoriesFor(weights.data ?? [], subjectId, input.termId ?? null);
        const avg = weightedAverage(entries, { includeFormative: input.includeFormative === "true", ...(categories.length ? { categories } : {}) });
        return { subjectId, average: avg.average, rounded: avg.rounded, count: avg.count, scale: avg.scale };
      }),
    };
  },
});
