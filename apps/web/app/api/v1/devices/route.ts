import { ApiError } from "@syllo/api";
import { z } from "zod";
import { createHandler } from "@/lib/api/server";

export const dynamic = "force-dynamic";

/**
 * Registers an Expo push token for the signed-in student (mobile). `timezone` is accepted for
 * forward compatibility; reminders use the profile timezone.
 */
export const POST = createHandler({
  name: "devices.register",
  auth: "user",
  schema: z.object({
    token: z.string().min(10).max(300),
    platform: z.enum(["ios", "android", "web"]),
    locale: z.enum(["lv", "en"]).optional(),
    timezone: z.string().max(64).optional(),
    deviceName: z.string().max(120).optional(),
    appVersion: z.string().max(40).optional(),
  }),
  rateLimit: { limit: 20, windowMs: 60_000 },
  handler: async ({ input, supabase, logger }) => {
    const { data, error } = await supabase.rpc("register_device_token", {
      p_token: input.token,
      p_platform: input.platform,
      ...(input.deviceName ? { p_device_name: input.deviceName } : {}),
      ...(input.appVersion ? { p_app_version: input.appVersion } : {}),
      ...(input.locale ? { p_locale: input.locale } : {}),
    });
    if (error) {
      // Database messages are not for clients (they can name constraints and echo values).
      logger.warn("devices.register_failed", { code: error.code });
      throw new ApiError("validation_failed", "The device could not be registered.", { details: { reason: "register_failed" } });
    }
    return { device: data ? { id: (data as { id?: string }).id ?? null, platform: input.platform } : null };
  },
});
