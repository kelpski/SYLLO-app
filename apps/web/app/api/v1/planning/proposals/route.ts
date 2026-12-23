import { createProposal, getEntitlements, PLAN_HORIZONS, requireEntitlement } from "@syllo/api/server";
import { z } from "zod";
import { createHandler } from "@/lib/api/server";

export const dynamic = "force-dynamic";

/** Builds a schedule proposal (stored as a draft plan version). Nothing changes until it is applied. */
export const POST = createHandler({
  name: "planning.proposals.create",
  auth: "user",
  schema: z.object({
    trigger: z.enum(["manual", "missed_session", "overran", "new_task", "completed_early"]).default("manual"),
    horizonDays: z.number().int().min(1).max(28).optional(),
  }),
  rateLimit: { limit: 20, windowMs: 60_000 },
  handler: async ({ input, user, supabase }) => {
    // Free: one week ahead. Longer horizons are advanced auto-scheduling (Pro), enforced here.
    if (input.horizonDays && input.horizonDays > PLAN_HORIZONS.schedulingDays.free) await requireEntitlement({ user, supabase }, "scheduling.advanced");
    const pro = (await getEntitlements(supabase, user.id)).keys.includes("scheduling.advanced");
    const maxHorizonDays = pro ? PLAN_HORIZONS.schedulingDays.pro : PLAN_HORIZONS.schedulingDays.free;
    return createProposal(supabase, user.id, { trigger: input.trigger, maxHorizonDays, ...(input.horizonDays ? { horizonDays: input.horizonDays } : {}) });
  },
});
