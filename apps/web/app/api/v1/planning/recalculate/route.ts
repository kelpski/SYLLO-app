import { recalculatePriorities } from "@syllo/api/server";
import { createHandler } from "@/lib/api/server";

export const dynamic = "force-dynamic";

/** Recomputes and stores priority level, score and explanation for the student's open tasks. */
export const POST = createHandler({
  name: "planning.recalculate",
  auth: "user",
  input: "none",
  rateLimit: { limit: 20, windowMs: 60_000 },
  handler: async ({ user, supabase }) => recalculatePriorities(supabase, user.id),
});
