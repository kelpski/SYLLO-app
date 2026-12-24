import { ApiError, importIcsFile } from "@syllo/api/server";
import { createHandler } from "@/lib/api/server";
import { readBoundedFormData } from "@/lib/api/body";
import { loadStudentContext, requireAdmin } from "@/lib/api/context";

export const dynamic = "force-dynamic";

const MAX_ICS = 5 * 1024 * 1024;

/** Imports an `.ics` calendar file (multipart field `file`). Re-importing updates, never duplicates. */
export const POST = createHandler({
  name: "imports.ics",
  auth: "user",
  rateLimit: { limit: 10, windowMs: 60_000 },
  handler: async ({ user, supabase, request }) => {
    // Multipart overhead is small: read at most one calendar file plus 64 KiB before parsing.
    const form = await readBoundedFormData(request, MAX_ICS + 64 * 1024, "integrations.ics.errors.tooLarge");
    const file = form?.get("file");
    if (!file || typeof file !== "object" || !("text" in file)) throw new ApiError("validation_failed", "Attach an .ics file.", { details: { messageKey: "integrations.ics.errors.noFile" } });
    if (file.size > MAX_ICS) throw new ApiError("validation_failed", "The calendar file is too large.", { details: { messageKey: "integrations.ics.errors.tooLarge" } });
    const text = await file.text();
    if (!/BEGIN:VCALENDAR/i.test(text.slice(0, 2_000))) throw new ApiError("validation_failed", "This is not a calendar (.ics) file.", { details: { messageKey: "integrations.ics.warnings.notCalendar" } });
    const admin = requireAdmin("Calendar import");
    const student = await loadStudentContext(supabase, user);
    return importIcsFile(admin, user.id, { text, fileName: file.name, timezone: student.timezone, now: new Date() });
  },
});
