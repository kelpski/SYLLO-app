import { describe, expect, it, vi } from "vitest";
import { ApiError, deleteAccount, exportAccountData, sessionInfo, signOutEverywhere, userFromClaims, type AuthenticatedUser } from "../src";

const nowSec = Math.floor(Date.parse("2026-12-01T12:00:00Z") / 1000);
const now = new Date(nowSec * 1000);

function user(amrAgeSeconds: number, email: string | null = "a@b.lv"): AuthenticatedUser {
  return {
    id: "user-1",
    email,
    role: "authenticated",
    aal: "aal1",
    sessionId: "s",
    isAnonymous: false,
    claims: { sub: "user-1", amr: [{ method: "password", timestamp: nowSec - amrAgeSeconds }] },
  };
}

function fakeAdmin(files: Record<string, Record<string, Array<{ name: string; id: string | null }>>>) {
  const removed: string[] = [];
  const admin = {
    storage: {
      from(bucket: string) {
        return {
          async list(dir: string) {
            const b = files[bucket];
            if (!b) return { data: null, error: { message: "Bucket not found", statusCode: "404" } };
            return { data: b[dir] ?? [], error: null };
          },
          async remove(paths: string[]) {
            removed.push(...paths.map((p) => `${bucket}:${p}`));
            return { data: [], error: null };
          },
        };
      },
    },
    auth: { admin: { deleteUser: vi.fn(async () => ({ data: {}, error: null })) } },
  };
  return { admin, removed };
}

describe("deleteAccount", () => {
  const files = {
    attachments: {
      "user-1": [{ name: "a.pdf", id: "1" }, { name: "task-9", id: null }],
      "user-1/task-9": [{ name: "b.png", id: "2" }],
    },
    imports: { "user-1": [] },
  };

  it("requires the service-role client", async () => {
    await expect(deleteAccount({ user: user(10), input: { confirmation: "DELETE" }, adminClient: null, createAnonClient: () => ({}) as never, now })).rejects.toMatchObject({ code: "requires_configuration" });
  });

  it("deletes storage recursively then the auth user when recently authenticated", async () => {
    const { admin, removed } = fakeAdmin(files);
    const result = await deleteAccount({ user: user(60), input: { confirmation: "DELETE" }, adminClient: admin as never, createAnonClient: () => { throw new Error("not needed"); }, now });
    expect(result).toEqual({ deleted: true, storageObjectsRemoved: 2 });
    expect(removed.sort()).toEqual(["attachments:user-1/a.pdf", "attachments:user-1/task-9/b.png"]);
    expect(admin.auth.admin.deleteUser).toHaveBeenCalledWith("user-1");
  });

  it("asks for re-authentication when the session is old", async () => {
    const { admin } = fakeAdmin(files);
    const err = await deleteAccount({ user: user(3600), input: { confirmation: "DELETE" }, adminClient: admin as never, createAnonClient: () => ({}) as never, now }).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.code).toBe("forbidden");
    expect(err.details.reason).toBe("reauthentication_required");
    expect(admin.auth.admin.deleteUser).not.toHaveBeenCalled();
  });

  it("accepts a correct password and rejects a wrong one", async () => {
    const { admin } = fakeAdmin(files);
    const anon = (ok: boolean) => ({
      auth: { signInWithPassword: async () => (ok ? { data: { user: { id: "user-1" } }, error: null } : { data: { user: null }, error: { message: "Invalid login credentials" } }) },
    });
    await expect(deleteAccount({ user: user(3600), input: { confirmation: "DELETE", password: "bad" }, adminClient: admin as never, createAnonClient: () => anon(false) as never, now })).rejects.toMatchObject({ details: { reason: "reauthentication_failed" } });
    await expect(deleteAccount({ user: user(3600), input: { confirmation: "DELETE", password: "good" }, adminClient: admin as never, createAnonClient: () => anon(true) as never, now })).resolves.toMatchObject({ deleted: true });
  });

  it("runs beforeDelete (billing cancellation) only after re-authentication, and aborts if it fails", async () => {
    const { admin, removed } = fakeAdmin(files);
    const beforeDelete = vi.fn(async () => undefined);
    // stale session without password: nothing cancelled
    await deleteAccount({ user: user(3600), input: { confirmation: "DELETE" }, adminClient: admin as never, createAnonClient: () => ({}) as never, now, beforeDelete }).catch(() => undefined);
    expect(beforeDelete).not.toHaveBeenCalled();
    // recent session: runs before anything is removed
    await deleteAccount({ user: user(60), input: { confirmation: "DELETE" }, adminClient: admin as never, createAnonClient: () => ({}) as never, now, beforeDelete });
    expect(beforeDelete).toHaveBeenCalledTimes(1);
    // a failing hook (Stripe down) leaves storage and the user untouched
    const second = fakeAdmin(files);
    const failing = async () => {
      throw new ApiError("unavailable", "Stripe down");
    };
    await expect(deleteAccount({ user: user(60), input: { confirmation: "DELETE" }, adminClient: second.admin as never, createAnonClient: () => ({}) as never, now, beforeDelete: failing })).rejects.toMatchObject({ code: "unavailable" });
    expect(second.removed).toEqual([]);
    expect(second.admin.auth.admin.deleteUser).not.toHaveBeenCalled();
    expect(removed.length).toBeGreaterThan(0);
  });
});

describe("exportAccountData / signOutEverywhere", () => {
  it("returns RPC data and maps a missing function to unavailable", async () => {
    const ok = { rpc: async () => ({ data: { profile: {} }, error: null }) };
    expect(await exportAccountData(ok as never)).toEqual({ profile: {} });
    const missing = { rpc: async () => ({ data: null, error: { code: "PGRST202", message: "not found" } }) };
    await expect(exportAccountData(missing as never)).rejects.toMatchObject({ code: "unavailable" });
  });
  it("revokes globally", async () => {
    const signOut = vi.fn(async () => ({ data: null, error: null }));
    await signOutEverywhere({ auth: { admin: { signOut } } } as never, "tok");
    expect(signOut).toHaveBeenCalledWith("tok", "global");
  });
});

describe("session helpers", () => {
  it("builds a user from claims and rejects non-authenticated roles", () => {
    expect(userFromClaims({ sub: "x", role: "anon" })).toBeNull();
    expect(userFromClaims({ role: "authenticated" })).toBeNull();
    const u = userFromClaims({ sub: "x", role: "authenticated", email: "a@b.lv", aal: "aal1", session_id: "s", app_metadata: { providers: ["email", "google"] }, amr: [{ method: "password", timestamp: nowSec }], exp: nowSec + 3600 })!;
    expect(u.id).toBe("x");
    const info = sessionInfo(u, "cookie");
    expect(info.user.providers).toEqual(["email", "google"]);
    expect(info.session.authenticatedAt).toBe(now.toISOString());
  });
});
