/**
 * RevenueCat (App Store / Google Play subscriptions). The app user id is the Supabase user id,
 * so the RevenueCat webhook (`POST /api/v1/webhooks/revenuecat`) can attach purchases to the
 * right account. Without a public SDK key for this platform the store is `requires_configuration`
 * — never a fake checkout.
 */
import { Linking, Platform } from "react-native";
import Purchases, { LOG_LEVEL, PURCHASES_ERROR_CODE, type CustomerInfo, type PurchasesPackage } from "react-native-purchases";

import { env } from "../env";
import { ignoreFailure } from "../ignoreFailure";

export type StoreAvailability = "available" | "requires_configuration" | "unavailable";

let configuredFor: string | null = null;

export function storeKey(): string | undefined {
  return Platform.OS === "ios" ? env.revenueCatIosKey : Platform.OS === "android" ? env.revenueCatAndroidKey : undefined;
}

export function storeAvailability(): StoreAvailability {
  if (Platform.OS !== "ios" && Platform.OS !== "android") return "unavailable";
  return storeKey() ? "available" : "requires_configuration";
}

/** Configure once, then switch users with logIn / logOut on auth changes. */
export async function syncStoreUser(userId: string | null): Promise<void> {
  const key = storeKey();
  if (!key || storeAvailability() !== "available") return;
  if (!configuredFor) {
    if (!userId) return;
    if (__DEV__) Purchases.setLogLevel(LOG_LEVEL.WARN);
    Purchases.configure({ apiKey: key, appUserID: userId });
    configuredFor = userId;
    return;
  }
  if (userId && userId !== configuredFor) {
    await Purchases.logIn(userId);
    configuredFor = userId;
  } else if (!userId) {
    await ignoreFailure(Purchases.logOut(), "store sign-out; anonymous after sign-out either way");
    configuredFor = "anonymous";
  }
}

export async function loadOffering() {
  const offerings = await Purchases.getOfferings();
  return offerings.current;
}

/** Optimistic hint only — the server's /billing/status decides access. */
export function hasProEntitlement(info: CustomerInfo | null): boolean {
  return !!info && Object.keys(info.entitlements.active).length > 0;
}

export async function purchase(pkg: PurchasesPackage): Promise<{ ok: true; info: CustomerInfo } | { ok: false; cancelled: boolean; message: string }> {
  try {
    const r = await Purchases.purchasePackage(pkg);
    return { ok: true, info: r.customerInfo };
  } catch (e) {
    const err = e as { code?: string; userCancelled?: boolean | null; message?: string };
    const cancelled = err.code === PURCHASES_ERROR_CODE.PURCHASE_CANCELLED_ERROR || err.userCancelled === true;
    return { ok: false, cancelled, message: err.message ?? "" };
  }
}

export function restore(): Promise<CustomerInfo> {
  return Purchases.restorePurchases();
}

/** Opens the store's subscription management page. */
export async function manageInStore(): Promise<void> {
  if (storeAvailability() === "available") {
    try {
      await Purchases.showManageSubscriptions();
      return;
    } catch {
      /* fall back to the store URL */
    }
  }
  await Linking.openURL(Platform.OS === "ios" ? "https://apps.apple.com/account/subscriptions" : "https://play.google.com/store/account/subscriptions");
}

/** Active App Store / Google Play subscriptions for this store account (empty when unavailable). */
export async function activeStoreSubscriptions(): Promise<string[]> {
  if (storeAvailability() !== "available" || !configuredFor) return [];
  try {
    const info = await Purchases.getCustomerInfo();
    return info.activeSubscriptions;
  } catch {
    return [];
  }
}

export function onCustomerInfo(cb: (info: CustomerInfo) => void): () => void {
  if (storeAvailability() !== "available" || !configuredFor) return () => {};
  Purchases.addCustomerInfoUpdateListener(cb);
  return () => Purchases.removeCustomerInfoUpdateListener(cb);
}
