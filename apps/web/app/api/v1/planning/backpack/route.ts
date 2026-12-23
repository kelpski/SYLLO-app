import { backpack } from "@syllo/api/server";
import { z } from "zod";
import { createHandler } from "@/lib/api/server";

export const dynamic = "force-dynamic";

/** What to pack for `date` (default: the next school day): lessons, due work, assessments. */
export const GET = createHandler({
  name: "planning.backpack",
  auth: "user",
  schema: z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }),
  handler: async ({ input, user, supabase }) => backpack(supabase, user.id, input.date ?? null),
});
