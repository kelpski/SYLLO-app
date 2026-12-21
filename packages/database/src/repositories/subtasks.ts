import type { SylloClient, TaskSubtaskInsert, TaskSubtaskRow, TaskSubtaskUpdate } from "../client";
import { assertOk, unwrap } from "../errors";

export async function listSubtasks(client: SylloClient, taskId: string): Promise<TaskSubtaskRow[]> {
  return unwrap(
    await client.from("task_subtasks").select("*").eq("task_id", taskId).order("sort_order").order("created_at"),
    "subtasks.list",
  );
}

export async function createSubtask(client: SylloClient, input: TaskSubtaskInsert): Promise<TaskSubtaskRow> {
  return unwrap(await client.from("task_subtasks").insert(input).select("*").single(), "subtasks.create");
}

export async function updateSubtask(client: SylloClient, id: string, patch: TaskSubtaskUpdate): Promise<TaskSubtaskRow> {
  return unwrap(await client.from("task_subtasks").update(patch).eq("id", id).select("*").single(), "subtasks.update");
}

export function setSubtaskCompleted(client: SylloClient, id: string, completed: boolean): Promise<TaskSubtaskRow> {
  return updateSubtask(client, id, { is_completed: completed });
}

export async function deleteSubtask(client: SylloClient, id: string): Promise<void> {
  assertOk(await client.from("task_subtasks").delete().eq("id", id), "subtasks.delete");
}

export async function reorderSubtasks(client: SylloClient, ids: readonly string[]): Promise<void> {
  await Promise.all(ids.map((id, index) => updateSubtask(client, id, { sort_order: index })));
}
