import { ApiError, planUpload, SIGNED_UPLOAD_TTL_SECONDS, UPLOAD_PURPOSES } from "@syllo/api/server";
import { z } from "zod";
import { createHandler } from "@/lib/api/server";
import { requireAdmin } from "@/lib/api/context";

export const dynamic = "force-dynamic";

const body = z.object({
  purpose: z.enum(UPLOAD_PURPOSES),
  fileName: z.string().trim().min(1).max(255),
  mimeType: z.string().trim().min(3).max(120),
  size: z.number().int().min(1).max(100 * 1024 * 1024),
});

/**
 * Step 1 of a direct-to-storage upload (contract in docs/architecture/api.md → "Uploads"):
 * validates purpose, type and size, then returns a one-path signed upload token for
 * `<bucket>/<uid>/<purpose>/<uuid>.<ext>`. The bytes never pass through this server.
 */
export const POST = createHandler({
  name: "uploads.create",
  auth: "user",
  schema: body,
  rateLimit: { limit: 30, windowMs: 60_000 },
  handler: async ({ input, user }) => {
    const plan = planUpload(user.id, input);
    const admin = requireAdmin("Uploads");
    const { data, error } = await admin.storage.from(plan.bucket).createSignedUploadUrl(plan.path);
    if (error || !data) throw new ApiError("unavailable", "Could not prepare the upload. Try again.", { details: { reason: "signed_upload_failed" } });
    return {
      bucket: plan.bucket,
      path: plan.path,
      storagePath: plan.storagePath,
      token: data.token,
      signedUrl: data.signedUrl,
      contentType: plan.contentType,
      maxBytes: plan.maxBytes,
      expiresAt: new Date(Date.now() + SIGNED_UPLOAD_TTL_SECONDS * 1000).toISOString(),
    };
  },
});
