import { cancelImport, getImport } from "@syllo/api/server";
import { createHandler } from "@/lib/api/server";

export const dynamic = "force-dynamic";

export const GET = createHandler({
  name: "imports.get",
  auth: "user",
  input: "none",
  handler: async ({ user, supabase, params }) => getImport(supabase, user.id, String(params.id)),
});

/** Cancels an import under review: candidates are skipped and uploaded originals deleted. */
export const DELETE = createHandler({
  name: "imports.cancel",
  auth: "user",
  input: "none",
  handler: async ({ user, supabase, params }) => cancelImport(supabase, user.id, String(params.id)),
});
