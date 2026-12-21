import { sessionInfo } from "@syllo/api";
import { createHandler } from "@/lib/api/server";

export const dynamic = "force-dynamic";

/** Who am I? Works with the web cookie session and mobile bearer tokens. */
export const GET = createHandler({
  name: "me",
  auth: "user",
  rateLimit: { limit: 120, windowMs: 60_000 },
  handler: ({ user, via }) => sessionInfo(user, via),
});
