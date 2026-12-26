import { parseTaskFromText } from "@syllo/ai";
import { enforceUsage, recordUsage } from "@syllo/api/server";
import { z } from "zod";
import { createHandler } from "@/lib/api/server";
import { getAi, loadStudentContext } from "@/lib/api/context";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { errorMessage } from "@syllo/utils";

export const dynamic = "force-dynamic";

/**
 * Natural-language quick add: turns "matemātikas mājasdarbs uz rītdienu 4.–12. uzdevums" into a
 * task DRAFT for the review form. Never saves anything. Without AI (or over the daily limit) the
 * deterministic Latvian/English lexicon parser is used and `usedAi` is false.
 */
export const POST = createHandler({
  name: "tasks.parse",
  auth: "user",
  schema: z.object({ text: z.string().trim().min(1).max(2_000), locale: z.enum(["lv", "en"]).optional() }),
  rateLimit: { limit: 30, windowMs: 60_000 },
  handler: async ({ input, user, supabase, request, logger }) => {
    const student = await loadStudentContext(supabase, user);
    const now = new Date();
    const { data: subjects } = await supabase.from("subjects").select("id, name").eq("user_id", user.id).is("deleted_at", null).is("archived_at", null);
    const { config, provider } = getAi();
    const admin = getSupabaseAdminClient();
    let useProvider = Boolean(provider && admin);
    if (useProvider) {
      try {
        await enforceUsage(admin!, user.id, student.plan, "message", config, now, student.timezone);
      } catch {
        useProvider = false; // over the limit: the lexicon still gives a useful draft
      }
    }
    const parseInput = { text: input.text, now, timezone: student.timezone, locale: input.locale ?? student.locale, subjects: subjects ?? [], signal: request.signal };
    let result;
    try {
      result = await parseTaskFromText({ ...parseInput, provider: useProvider ? provider : null });
    } catch (error) {
      if (!useProvider) throw error;
      // AI provider failed: the deterministic lexicon still gives a draft (reported as usedAi=false).
      logger.warn("tasks.parse.ai_fallback", { error: errorMessage(error) });
      result = await parseTaskFromText({ ...parseInput, provider: null });
    }
    if (result.source === "ai" && admin) await recordUsage(admin, user.id, "nl_parse", now, student.timezone, result.usage ?? {});
    return { draft: result.task, hints: result.hints, usedAi: result.source === "ai" };
  },
});
