import type { DbEnum, DeviceTokenRow, SylloClient } from "../client";
import type { Json } from "../types";
import { unwrap } from "../errors";

/** GDPR export of every row the caller owns (secret references stripped). */
export async function exportMyData(client: SylloClient): Promise<Json> {
  return unwrap(await client.rpc("export_my_data"), "account.export");
}

/** Registers (or moves) a push token to the signed-in user. */
export async function registerDeviceToken(
  client: SylloClient,
  input: { token: string; platform: DbEnum<"device_platform">; deviceName?: string; appVersion?: string; locale?: DbEnum<"locale"> },
): Promise<DeviceTokenRow> {
  return unwrap(
    await client.rpc("register_device_token", {
      p_token: input.token,
      p_platform: input.platform,
      p_device_name: input.deviceName,
      p_app_version: input.appVersion,
      p_locale: input.locale,
    }),
    "account.registerDevice",
  );
}

export async function hasEntitlement(client: SylloClient, entitlement: string): Promise<boolean> {
  return unwrap(await client.rpc("has_entitlement", { p_entitlement: entitlement }), "account.hasEntitlement");
}
