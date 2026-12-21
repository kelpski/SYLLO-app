/**
 * Persists the active focus session (SQLite-backed kv-store, survives app kills and reboots).
 * The UI layer (stage 2) and Live Activity/widget updates read from `useFocusTimer`.
 */
import Storage from "expo-sqlite/kv-store";

import { deserialize, serialize, type TimerState } from "./timer";

const KEY = "syllo.focus.active";

export async function loadTimer(): Promise<TimerState> {
  return deserialize(await Storage.getItemAsync(KEY));
}

export async function saveTimer(state: TimerState): Promise<void> {
  if (state.status === "idle") await Storage.removeItemAsync(KEY);
  else await Storage.setItemAsync(KEY, serialize(state));
}
