import type { SupabaseClient } from "@supabase/supabase-js";
import { isRecentlyAuthenticated, type DeleteAccountInput } from "@syllo/auth";
import { ApiError } from "../errors";
import type { AuthenticatedUser } from "../handler";
import type { Logger } from "../logging";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyClient = SupabaseClient<any, any, any>;

/**
 * Private storage buckets whose objects live under `<user_id>/…`.
 * Mirrors the private buckets created in supabase/migrations/20261221000010_storage_realtime.sql.
 */
export const USER_STORAGE_BUCKETS = ["imports", "documents", "attachments", "avatars"] as const;

const MAX_OBJECTS_PER_ACCOUNT = 20_000;

/** Calls the `export_my_data()` RPC (SECURITY INVOKER, RLS-scoped) and returns its JSON. */
export async function exportAccountData(userClient: AnyClient): Promise<unknown> {
  const { data, error } = await userClient.rpc("export_my_data");
  if (error) {
    if (error.code === "PGRST202" || error.code === "42883") {
      throw new ApiError("unavailable", "Data export is not available yet: the database function is missing.");
    }
    throw new ApiError("internal", "Could not export your data.", { cause: error });
  }
  return data;
}

/** Revokes every refresh token of the user (all devices), including the current one. */
export async function signOutEverywhere(client: AnyClient, accessToken: string): Promise<void> {
  const { error } = await client.auth.admin.signOut(accessToken, "global");
  if (error && error.status !== 401 && error.status !== 404) {
    throw new ApiError("internal", "Could not sign out of all devices.", { cause: error });
  }
}

/** Lists every object path under `prefix` in a bucket (depth-first, bounded). */
export async function listObjectPaths(admin: AnyClient, bucket: string, prefix: string, limit = MAX_OBJECTS_PER_ACCOUNT): Promise<string[] | null> {
  const paths: string[] = [];
  const stack = [prefix];
  while (stack.length > 0) {
    const dir = stack.pop()!;
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await admin.storage.from(bucket).list(dir, { limit: 1000, offset });
      if (error) {
        // A bucket that doesn't exist yet is not an error for deletion purposes.
        const status = (error as { statusCode?: string | number; status?: number }).statusCode ?? (error as { status?: number }).status;
        if (String(status) === "404" || /not found/i.test(error.message)) return null;
        throw new ApiError("internal", "Could not list stored files.", { cause: error });
      }
      for (const entry of data ?? []) {
        const full = `${dir}/${entry.name}`;
        // Folders are returned with a null id.
        if (entry.id === null) stack.push(full);
        else paths.push(full);
        if (paths.length >= limit) return paths;
      }
      if (!data || data.length < 1000) break;
    }
  }
  return paths;
}

export interface DeleteAccountDeps {
  user: AuthenticatedUser;
  input: DeleteAccountInput;
  /** Service-role client; null when SUPABASE_SERVICE_ROLE_KEY is not configured. */
  adminClient: AnyClient | null;
  /**
   * Runs after re-authentication succeeded and before anything is deleted (e.g. cancel billing,
   * revoke third-party grants). Throwing aborts the deletion with nothing removed.
   */
  beforeDelete?: () => Promise<void>;
  /** Fresh anon client (no persisted session) used only to re-verify the password. */
  createAnonClient: () => AnyClient;
  now?: Date;
  reauthMaxAgeSeconds?: number;
  buckets?: readonly string[];
  logger?: Logger;
}

export interface DeleteAccountResult {
  deleted: true;
  storageObjectsRemoved: number;
}

/**
 * Permanently deletes the account:
 * 1. require recent authentication (≤ 10 min) or a correct password;
 * 2. delete every storage object under the user's prefix in each private bucket;
 * 3. delete the auth user — all `public.*` rows cascade via `on delete cascade`.
 */
export async function deleteAccount(deps: DeleteAccountDeps): Promise<DeleteAccountResult> {
  const { user, input, adminClient } = deps;
  const now = deps.now ?? new Date();

  if (!adminClient) {
    throw new ApiError("requires_configuration", "Account deletion requires SUPABASE_SERVICE_ROLE_KEY on the server.");
  }

  const recent = isRecentlyAuthenticated(user.claims as { amr?: never }, now, deps.reauthMaxAgeSeconds);
  if (!recent) {
    if (!input.password || !user.email) {
      throw new ApiError("forbidden", "Please confirm it's you before deleting your account.", {
        details: { reason: "reauthentication_required", passwordAccepted: Boolean(user.email) },
      });
    }
    const anon = deps.createAnonClient();
    const { data, error } = await anon.auth.signInWithPassword({ email: user.email, password: input.password });
    if (error || data.user?.id !== user.id) {
      throw new ApiError("forbidden", "The password is incorrect.", { details: { reason: "reauthentication_failed" } });
    }
  }

  await deps.beforeDelete?.();

  let removed = 0;
  for (const bucket of deps.buckets ?? USER_STORAGE_BUCKETS) {
    const paths = await listObjectPaths(adminClient, bucket, user.id);
    if (!paths || paths.length === 0) continue;
    for (let i = 0; i < paths.length; i += 100) {
      const chunk = paths.slice(i, i + 100);
      const { error } = await adminClient.storage.from(bucket).remove(chunk);
      if (error) throw new ApiError("internal", "Could not delete stored files.", { cause: error });
      removed += chunk.length;
    }
  }

  const { error } = await adminClient.auth.admin.deleteUser(user.id);
  if (error) throw new ApiError("internal", "Could not delete the account.", { cause: error });

  deps.logger?.info("account deleted", { userId: user.id, storageObjectsRemoved: removed });
  return { deleted: true, storageObjectsRemoved: removed };
}
