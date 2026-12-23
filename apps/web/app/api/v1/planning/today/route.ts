import { todayPlan } from "@syllo/api/server";
import { createHandler } from "@/lib/api/server";

export const dynamic = "force-dynamic";

/** Daily summary: what to do today, the recommendation, top priorities, predicted finish, next lesson. */
export const GET = createHandler({
  name: "planning.today",
  auth: "user",
  input: "none",
  handler: async ({ user, supabase }) => todayPlan(supabase, user.id),
});
