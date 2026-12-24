/** Account data rights: export (API, falling back to the `export_my_data` RPC) and deletion. */
import { exportMyData } from "@syllo/database";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";

import { api, isApiError } from "./api";
import { storeSubscriptionFlag } from "./accountFlags";
import { requireSupabase } from "./supabase";

export async function exportAndShare(): Promise<void> {
  let data: unknown;
  try {
    data = await api.get<unknown>("/account/export");
  } catch (e) {
    if (isApiError(e) && (e.code === "unauthorized" || e.code === "forbidden")) throw e;
    data = await exportMyData(requireSupabase()); // RLS-scoped RPC
  }
  const file = new File(Paths.cache, `syllo-export-${new Date().toISOString().slice(0, 10)}.json`);
  if (file.exists) file.delete();
  file.create();
  file.write(JSON.stringify(data, null, 2));
  if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(file.uri, { mimeType: "application/json", dialogTitle: "Syllo" });
}

/** Server-side deletion (needs a recent sign-in or the password). */
export async function deleteAccount(password?: string): Promise<{ storeSubscriptionActive: boolean }> {
  const r = await api.delete<unknown>("/account", { confirmation: "DELETE", ...(password ? { password } : {}) });
  return { storeSubscriptionActive: storeSubscriptionFlag(r) };
}

