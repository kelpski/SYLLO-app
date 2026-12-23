import { PLAN_HORIZONS, requireEntitlement, workload } from "@syllo/api/server";
import { z } from "zod";
import { createHandler } from "@/lib/api/server";

export const dynamic = "force-dynamic";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** Daily workload forecast (required vs available minutes) for `from`–`to` (local dates). */
export const GET = createHandler({
  name: "planning.workload",
  auth: "user",
  schema: z.object({ from: date.optional(), to: date.optional() }),
  handler: async ({ input, user, supabase }) => {
    // Up to two weeks on Free; longer forecasts are advanced workload forecasting (Pro).
    if (input.from && input.to) {
      const days = Math.round((Date.parse(`${input.to}T00:00:00Z`) - Date.parse(`${input.from}T00:00:00Z`)) / 86_400_000) + 1;
      if (days > PLAN_HORIZONS.workloadDays.free) await requireEntitlement({ user, supabase }, "workload.advanced");
    }
    return workload(supabase, user.id, input);
  },
});
