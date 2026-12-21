import { signOutEverywhere } from "@syllo/api";
import { createHandler } from "@/lib/api/server";

export const dynamic = "force-dynamic";

/** Revokes every session of the user on all devices (refresh tokens), including this one. */
export const POST = createHandler({
  name: "account.signOutAll",
  auth: "user",
  rateLimit: { limit: 5, windowMs: 60_000 },
  handler: async ({ supabase, accessToken, via }) => {
    await signOutEverywhere(supabase, accessToken);
    // Clear this browser's cookies too (local scope: no extra server call needed).
    if (via === "cookie") await supabase.auth.signOut({ scope: "local" });
    return { signedOut: true };
  },
});
