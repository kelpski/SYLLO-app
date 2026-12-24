/**
 * Supabase client for the mobile app.
 *
 * - Session persisted in the Keychain/Keystore (chunked SecureStore adapter).
 * - PKCE flow so OAuth / email links return a `code` we exchange in-app.
 * - Auto refresh runs only while the app is foregrounded (AppState), as recommended for RN.
 * - Typed with the shared `Database` schema (`SylloClient` from `@syllo/database`).
 */
import { createClient } from "@supabase/supabase-js";
import type { Database, SylloClient } from "@syllo/database";
import * as SecureStore from "expo-secure-store";
import { AppState, Platform } from "react-native";

import { createChunkedStorage } from "./auth/chunkedSecureStore";
import { env, isSupabaseConfigured } from "./env";

const storage =
  Platform.OS === "web"
    ? undefined // supabase-js falls back to localStorage on web (dev preview only)
    : createChunkedStorage({
        getItemAsync: (k) => SecureStore.getItemAsync(k),
        setItemAsync: (k, v) =>
          SecureStore.setItemAsync(k, v, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK }),
        deleteItemAsync: (k) => SecureStore.deleteItemAsync(k),
      });

let client: SylloClient | null = null;

/** Returns the Supabase client, or `null` when the app is not configured (see ConfigRequired screen). */
export function getSupabase(): SylloClient | null {
  if (!isSupabaseConfigured) return null;
  if (!client) {
    client = createClient<Database>(env.supabaseUrl!, env.supabaseAnonKey!, {
      auth: {
        storage,
        storageKey: "syllo.auth",
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
        flowType: "pkce",
      },
      global: { headers: { "x-syllo-client": `mobile/${Platform.OS}` } },
    });
    if (Platform.OS !== "web") {
      AppState.addEventListener("change", (state) => {
        if (state === "active") void client?.auth.startAutoRefresh();
        else void client?.auth.stopAutoRefresh();
      });
    }
  }
  return client;
}

/** Throws a clear error when used before configuration; prefer `getSupabase()` in UI code. */
export function requireSupabase(): SylloClient {
  const c = getSupabase();
  if (!c) throw new Error("Supabase is not configured (EXPO_PUBLIC_SUPABASE_URL / EXPO_PUBLIC_SUPABASE_ANON_KEY).");
  return c;
}

/** Current access token (refreshing if needed) for calls to the Zerrlo API. */
export async function getAccessToken(): Promise<string | null> {
  const c = getSupabase();
  if (!c) return null;
  const { data } = await c.auth.getSession();
  return data.session?.access_token ?? null;
}
