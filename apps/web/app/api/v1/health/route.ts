import { createHandler } from "@/lib/api/server";
import { getPublicSupabaseEnv } from "@/lib/env";

export const dynamic = "force-dynamic";

/** Liveness + configuration report. Never reveals secret values, only whether they are set. */
export const GET = createHandler({
  name: "health",
  auth: "public",
  rateLimit: { limit: 60, windowMs: 60_000 },
  handler: () => ({
    status: "ok",
    time: new Date().toISOString(),
    version: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? "dev",
    services: {
      supabase: getPublicSupabaseEnv() ? "configured" : "requires_configuration",
      serviceRole: process.env.SUPABASE_SERVICE_ROLE_KEY ? "configured" : "requires_configuration",
      ai: process.env.OPENAI_API_KEY ? "configured" : "requires_configuration",
      payments: process.env.STRIPE_SECRET_KEY ? "configured" : "requires_configuration",
      cron: process.env.CRON_SECRET ? "configured" : "requires_configuration",
    },
  }),
});
