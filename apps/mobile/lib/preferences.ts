/** Direct user_preferences writes (settings toggles), then refresh the cached copy. */
import { updateUserPreferences, type UserPreferencesRow } from "@syllo/database";

import { invalidate } from "./data/queryBus";
import { getSupabase } from "./supabase";

export async function savePreference(patch: Partial<UserPreferencesRow>, onError: () => void) {
  const db = getSupabase();
  if (!db) return;
  try {
    await updateUserPreferences(db, patch as never);
    invalidate("preferences");
  } catch {
    onError();
  }
}

