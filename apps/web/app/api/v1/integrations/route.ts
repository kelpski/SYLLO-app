import { getIntegrationCatalog } from "@syllo/integrations";
import { z } from "zod";
import { createHandler } from "@/lib/api/server";

export const dynamic = "force-dynamic";

/** Integration catalogue with honest availability, plus the student's calendar connections. */
export const GET = createHandler({
  name: "integrations.list",
  auth: "user",
  schema: z.object({ platform: z.enum(["web", "ios", "android"]).default("web") }),
  handler: async ({ input, user, supabase }) => {
    const catalog = getIntegrationCatalog(process.env, { platform: input.platform });
    const { data: connections } = await supabase
      .from("calendar_connections")
      .select("id, provider, display_name, status, last_synced_at, last_error, created_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false });
    return { catalog, connections: connections ?? [] };
  },
});
