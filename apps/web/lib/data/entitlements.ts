import "server-only";

import { cache } from "react";
import { getSupabaseServerClient } from "../supabase/server";

/** "pro" only when an active `pro` entitlement exists (written by billing webhooks). */
export const getPlan = cache(async (): Promise<"free" | "pro"> => {
  const supabase = await getSupabaseServerClient();
  if (!supabase) return "free";
  const { data, error } = await supabase.rpc("has_entitlement", { p_entitlement: "pro" });
  return !error && data === true ? "pro" : "free";
});
