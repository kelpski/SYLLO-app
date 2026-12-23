import { confirmImport } from "@syllo/api/server";
import { TASK_TYPES } from "@syllo/types";
import { z } from "zod";
import { createHandler } from "@/lib/api/server";

export const dynamic = "force-dynamic";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const time = z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/);
const body = z.object({
  candidates: z
    .array(
      z.object({
        id: z.uuid(),
        selected: z.boolean(),
        mergeIntoTaskId: z.uuid().optional(),
        edits: z
          .object({
            title: z.string().trim().min(1).max(300).optional(),
            subjectId: z.uuid().nullable().optional(),
            taskType: z.enum(TASK_TYPES).optional(),
            dueDate: date.nullable().optional(),
            dueTime: time.nullable().optional(),
            estimatedMinutes: z.number().int().min(1).max(1440).nullable().optional(),
            notes: z.string().max(5000).nullable().optional(),
          })
          .optional(),
      }),
    )
    .max(200),
});

/** Turns the selected candidates into tasks (idempotent: retrying returns the same task ids). */
export const POST = createHandler({
  name: "imports.confirm",
  auth: "user",
  schema: body,
  rateLimit: { limit: 20, windowMs: 60_000 },
  handler: async ({ input, user, supabase, params }) => confirmImport(supabase, user.id, String(params.id), input.candidates),
});
