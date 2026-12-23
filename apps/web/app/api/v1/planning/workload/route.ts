import { workload } from "@syllo/api/server";
import { z } from "zod";
import { createHandler } from "@/lib/api/server";

export const dynamic = "force-dynamic";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** Daily workload forecast (required vs available minutes) for `from`–`to` (local dates). */
export const GET = createHandler({
  name: "planning.workload",
  auth: "user",
  schema: z.object({ from: date.optional(), to: date.optional() }),
  handler: async ({ input, user, supabase }) => workload(supabase, user.id, input),
});
