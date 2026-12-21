import type {
  DbEnum,
  NotificationPreferenceRow,
  NotificationPreferenceUpdate,
  ProfileRow,
  ProfileUpdate,
  SylloClient,
  UserPreferencesRow,
  UserPreferencesUpdate,
} from "../client";
import { unwrap } from "../errors";

/** The signed-in student's profile (RLS limits the table to one row). */
export async function getProfile(client: SylloClient): Promise<ProfileRow> {
  return unwrap(await client.from("profiles").select("*").single(), "profile.get");
}

export async function updateProfile(client: SylloClient, patch: Omit<ProfileUpdate, "user_id" | "is_demo">): Promise<ProfileRow> {
  return unwrap(await client.from("profiles").update(patch).not("user_id", "is", null).select("*").single(), "profile.update");
}

export async function getUserPreferences(client: SylloClient): Promise<UserPreferencesRow> {
  return unwrap(await client.from("user_preferences").select("*").single(), "preferences.get");
}

export async function updateUserPreferences(
  client: SylloClient,
  patch: Omit<UserPreferencesUpdate, "user_id">,
): Promise<UserPreferencesRow> {
  return unwrap(
    await client.from("user_preferences").update(patch).not("user_id", "is", null).select("*").single(),
    "preferences.update",
  );
}

export async function listNotificationPreferences(client: SylloClient): Promise<NotificationPreferenceRow[]> {
  return unwrap(await client.from("notification_preferences").select("*").order("category"), "notificationPrefs.list");
}

export async function updateNotificationPreference(
  client: SylloClient,
  category: DbEnum<"notification_category">,
  patch: Omit<NotificationPreferenceUpdate, "user_id" | "category">,
): Promise<NotificationPreferenceRow> {
  return unwrap(
    await client.from("notification_preferences").update(patch).eq("category", category).select("*").single(),
    "notificationPrefs.update",
  );
}
