import { ApiError } from "@syllo/api";
import { createHandler } from "@/lib/api/server";
import { requireAdmin } from "@/lib/api/context";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Daily retention job: `purge_expired_data()` then deletes the storage objects it returns. */
export const POST = createHandler({
  name: "cron.purge",
  auth: "cron",
  input: "none",
  handler: async () => {
    const admin = requireAdmin("Data retention");
    const { data, error } = await admin.rpc("purge_expired_data", {});
    if (error) throw new ApiError("internal", "Retention job failed.");
    const result = (data ?? {}) as { counts?: Record<string, number>; storage_objects?: Array<{ bucket: string; path: string }> };
    const byBucket = new Map<string, string[]>();
    for (const o of result.storage_objects ?? []) if (o?.bucket && o.path) byBucket.set(o.bucket, [...(byBucket.get(o.bucket) ?? []), o.path]);
    let removed = 0;
    for (const [bucket, paths] of byBucket) {
      for (let i = 0; i < paths.length; i += 100) {
        const res = await admin.storage.from(bucket).remove(paths.slice(i, i + 100));
        if (!res.error) removed += res.data?.length ?? 0;
      }
    }
    return { counts: result.counts ?? {}, storageObjectsRemoved: removed };
  },
});

export const GET = POST;
