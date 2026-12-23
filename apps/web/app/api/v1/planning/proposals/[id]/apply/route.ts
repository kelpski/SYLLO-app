import { applyProposalById } from "@syllo/api/server";
import { z } from "zod";
import { createHandler } from "@/lib/api/server";

export const dynamic = "force-dynamic";

/**
 * Applies a proposal (optionally only the selected change ids). Locked, manual and external
 * sessions/events are never moved, even when the proposal names them.
 */
export const POST = createHandler({
  name: "planning.proposals.apply",
  auth: "user",
  schema: z.object({ selection: z.array(z.string().min(1).max(200)).max(500).optional() }),
  rateLimit: { limit: 20, windowMs: 60_000 },
  handler: async ({ input, user, supabase, params }) => applyProposalById(supabase, user.id, String(params.id), input.selection ?? null),
});
