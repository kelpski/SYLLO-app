import { getAiStatus, loadAiConfig } from "@syllo/ai";
import { createHandler } from "@/lib/api/server";
import { getServiceRoleKey } from "@/lib/env.server";

export const dynamic = "force-dynamic";

/** Whether AI study features can run (never reveals keys). */
export const GET = createHandler({
  name: "study.status",
  auth: "user",
  rateLimit: { limit: 120, windowMs: 60_000 },
  handler: () => {
    const status = getAiStatus(loadAiConfig(process.env));
    const usageTracking = Boolean(getServiceRoleKey());
    return { ai: status.available && usageTracking ? "available" : "requires_configuration", vision: status.available && usageTracking };
  },
});
