"use client";

import type { SylloClient } from "@syllo/database";
import { getSupabaseBrowserClient } from "../supabase/client";

/** Typed browser client; throws when Supabase isn't configured (app routes require it). */
export function useSupabase(): SylloClient {
  const client = getSupabaseBrowserClient();
  if (!client) throw new Error("Supabase is not configured");
  return client;
}
