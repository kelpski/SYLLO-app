import { z } from "zod";
import { createHandler } from "@/lib/api/server";

export const dynamic = "force-dynamic";

/** In-app notification inbox: sent (and due) notifications, newest first. */
export const GET = createHandler({
  name: "notifications.list",
  auth: "user",
  schema: z.object({ limit: z.coerce.number().int().min(1).max(100).default(30), unread: z.enum(["true", "false"]).optional() }),
  handler: async ({ input, user, supabase }) => {
    let q = supabase
      .from("notifications")
      .select("id, category, title, body, scheduled_for, sent_at, read_at, data, task_id, status")
      .eq("user_id", user.id)
      .in("status", ["sent", "scheduled"])
      .lte("scheduled_for", new Date().toISOString())
      .order("scheduled_for", { ascending: false })
      .limit(input.limit);
    if (input.unread === "true") q = q.is("read_at", null);
    const { data, error } = await q;
    if (error) throw error;
    const items = data ?? [];
    return { notifications: items, unread: items.filter((n) => !n.read_at).length };
  },
});
