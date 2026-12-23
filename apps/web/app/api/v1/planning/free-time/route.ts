import { freeTime } from "@syllo/api/server";
import { z } from "zod";
import { createHandler } from "@/lib/api/server";

export const dynamic = "force-dynamic";

/** "I have N minutes": the best things to do right now. */
export const GET = createHandler({
  name: "planning.freeTime",
  auth: "user",
  schema: z.object({ minutes: z.coerce.number().int().min(5).max(480).default(30) }),
  handler: async ({ input, user, supabase }) => freeTime(supabase, user.id, input.minutes),
});
