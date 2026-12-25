import { exportAccountData } from "@syllo/api";
import { createHandler } from "@/lib/api/server";

export const dynamic = "force-dynamic";

/** GDPR Art. 15/20 export: everything Werloo stores about the caller, as a JSON download. */
export const GET = createHandler({
  name: "account.export",
  auth: "user",
  rateLimit: { limit: 3, windowMs: 10 * 60_000 },
  handler: async ({ supabase, user, requestId }) => {
    const data = await exportAccountData(supabase);
    const date = new Date().toISOString().slice(0, 10);
    const body = JSON.stringify(
      { format: "syllo-export", version: 1, exportedAt: new Date().toISOString(), userId: user.id, data },
      null,
      2,
    );
    return new Response(body, {
      status: 200,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "content-disposition": `attachment; filename="werloo-export-${date}.json"`,
        "cache-control": "no-store",
        "x-request-id": requestId,
      },
    });
  },
});
