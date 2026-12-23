import { ApiError } from "@syllo/api";
import { createHandler } from "@/lib/api/server";

export const dynamic = "force-dynamic";

/** Marks one notification read (`id` = "all" marks every one). */
export const POST = createHandler({
  name: "notifications.read",
  auth: "user",
  input: "none",
  handler: async ({ user, supabase, params }) => {
    const id = String(params.id);
    const now = new Date().toISOString();
    if (id === "all") {
      const res = await supabase.from("notifications").update({ read_at: now }).eq("user_id", user.id).is("read_at", null);
      if (res.error) throw new ApiError("internal", "Could not update notifications.");
      return { read: true };
    }
    const { data, error } = await supabase.from("notifications").update({ read_at: now }).eq("id", id).eq("user_id", user.id).select("id").maybeSingle();
    if (error || !data) throw new ApiError("not_found", "Notification not found.");
    return { read: true };
  },
});
