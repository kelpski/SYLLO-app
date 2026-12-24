/**
 * Deletion response (`DELETE /api/v1/account`, final contract):
 * `{ deleted, storageObjectsRemoved, storeSubscription: { active, stores, renewsAt }, revenueCat }`.
 * Pure (unit-tested).
 */
export type StoreName = "app_store" | "play_store" | "other";

export interface DeletionResult {
  deleted: boolean;
  storageObjectsRemoved: number;
  storeSubscription: { active: boolean; stores: StoreName[]; renewsAt: string | null };
  revenueCat: "deleted" | "not_found" | "requires_configuration" | "failed" | null;
}

export function parseDeletionResult(body: unknown): DeletionResult {
  const o = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const s = (o.storeSubscription && typeof o.storeSubscription === "object" ? o.storeSubscription : {}) as Record<string, unknown>;
  const stores = Array.isArray(s.stores) ? s.stores.filter((x): x is StoreName => x === "app_store" || x === "play_store" || x === "other") : [];
  const rc = o.revenueCat;
  return {
    deleted: o.deleted === true,
    storageObjectsRemoved: typeof o.storageObjectsRemoved === "number" ? o.storageObjectsRemoved : 0,
    storeSubscription: { active: s.active === true, stores, renewsAt: typeof s.renewsAt === "string" ? s.renewsAt : null },
    revenueCat: rc === "deleted" || rc === "not_found" || rc === "requires_configuration" || rc === "failed" ? rc : null,
  };
}

/** Store label for the cancel-in-store warning. */
export function storeLabel(stores: readonly StoreName[], platform: string): string {
  if (stores.includes("app_store") && !stores.includes("play_store")) return "App Store";
  if (stores.includes("play_store") && !stores.includes("app_store")) return "Google Play";
  return platform === "ios" ? "App Store" : "Google Play";
}
