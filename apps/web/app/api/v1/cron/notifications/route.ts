import { planForUser, recalculatePriorities, sendDueNotifications } from "@syllo/api/server";
import { formatEngineMessage } from "@syllo/i18n";
import { ExpoPushSender, loadPushConfig } from "@syllo/notifications";
import { createHandler } from "@/lib/api/server";
import { requireAdmin } from "@/lib/api/context";
import { errorMessage } from "@syllo/utils";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const USERS_PER_RUN = 500;

/**
 * Scheduler (Vercel Cron / Supabase cron, `Authorization: Bearer $CRON_SECRET`, every 15 min):
 * 0. refreshes stored task priorities (time-based level changes, e.g. overdue ⇒ critical);
 * 1. plans each active student's reminders and upserts them by dedupe key (obsolete ones cancelled);
 * 2. sends every due notification through Expo push and revokes tokens Expo reports invalid.
 */
export const POST = createHandler({
  name: "cron.notifications",
  auth: "cron",
  input: "none",
  handler: async ({ logger }) => {
    const admin = requireAdmin("Notification scheduling");
    const now = new Date();
    const { data: users } = await admin.from("profiles").select("user_id").not("onboarding_completed_at", "is", null).is("deleted_requested_at", null).order("updated_at", { ascending: false }).limit(USERS_PER_RUN);
    const render = (m: { key: string; params?: Record<string, unknown> }, locale: "lv" | "en") => formatEngineMessage(locale, m as never);
    let scheduled = 0;
    let cancelled = 0;
    let failures = 0;
    for (const u of users ?? []) {
      try {
        // Refresh stored priorities first (deadlines crossed since the last run make tasks critical).
        await recalculatePriorities(admin, u.user_id, now);
        const r = await planForUser(admin, u.user_id, render, now);
        scheduled += r.scheduled;
        cancelled += r.cancelled;
      } catch (error) {
        failures++;
        logger.warn("cron.notifications.plan_failed", { error: errorMessage(error) });
      }
    }
    const sender = new ExpoPushSender({ config: loadPushConfig(process.env) });
    const delivery = await sendDueNotifications(admin, sender, now);
    return { users: users?.length ?? 0, scheduled, cancelled, failures, ...delivery };
  },
});

export const GET = POST;
