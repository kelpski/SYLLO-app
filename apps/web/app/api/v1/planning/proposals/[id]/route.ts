import { getProposal } from "@syllo/api/server";
import { createHandler } from "@/lib/api/server";

export const dynamic = "force-dynamic";

export const GET = createHandler({
  name: "planning.proposals.get",
  auth: "user",
  input: "none",
  handler: async ({ user, supabase, params }) => getProposal(supabase, user.id, String(params.id)),
});
