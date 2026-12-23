import { createRecoveryProposal } from "@syllo/api/server";
import { createHandler } from "@/lib/api/server";

export const dynamic = "force-dynamic";

/** "I'm behind": a catch-up plan, returned as a proposal the student reviews before applying. */
export const POST = createHandler({
  name: "planning.recovery",
  auth: "user",
  input: "none",
  rateLimit: { limit: 10, windowMs: 60_000 },
  handler: async ({ user, supabase }) => createRecoveryProposal(supabase, user.id),
});
