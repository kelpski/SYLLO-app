import { undoProposalById } from "@syllo/api/server";
import { createHandler } from "@/lib/api/server";

export const dynamic = "force-dynamic";

/** Restores the plan as it was before the proposal was applied (sessions the student moved since stay put). */
export const POST = createHandler({
  name: "planning.proposals.undo",
  auth: "user",
  input: "none",
  rateLimit: { limit: 20, windowMs: 60_000 },
  handler: async ({ user, supabase, params }) => undoProposalById(supabase, user.id, String(params.id)),
});
