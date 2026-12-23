import { billingStatus } from "@syllo/api/server";
import { createHandler } from "@/lib/api/server";
import { limits } from "@/lib/api/billing";
import { loadStudentContext } from "@/lib/api/context";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

/** Current plan, subscription state, entitlements and AI usage meters (server-computed). */
export const GET = createHandler({
  name: "billing.status",
  auth: "user",
  input: "none",
  handler: async ({ user, supabase }) => {
    const student = await loadStudentContext(supabase, user);
    return billingStatus({ db: supabase, admin: getSupabaseAdminClient(), userId: user.id, timezone: student.timezone, limits: limits() });
  },
});
