/** Real `RepoAdapter` bound to the Supabase client (`@syllo/database` repositories). */
import {
  RepositoryError,
  createCalendarEvent,
  createStudySession,
  createSubtask,
  createTask,
  deleteSubtask,
  softDeleteCalendarEvent,
  softDeleteStudySession,
  softDeleteTask,
  toRepositoryError,
  updateSubtask,
  updateTask,
  type SylloClient,
} from "@syllo/database";

import type { RepoAdapter } from "./repoTransport";
import type { Mutation, Row } from "./types";

type Table = "tasks" | "task_subtasks" | "study_sessions" | "calendar_events" | "subjects" | "grades";

const TABLE: Partial<Record<Mutation["entity"], Table>> = {
  task: "tasks",
  subtask: "task_subtasks",
  study_session: "study_sessions",
  event: "calendar_events",
  subject: "subjects",
  grade: "grades",
};

function table(entity: Mutation["entity"]): Table {
  const t = TABLE[entity];
  if (!t) throw new RepositoryError("validation", `Unsupported offline entity: ${entity}`, { operation: "offline.table" });
  return t;
}

/** Version-checked update for tables whose repository has no `expectedVersion` option. */
async function updateWithVersion(db: SylloClient, t: Table, id: string, patch: Row, expected: number | undefined): Promise<Row> {
  // The generated table types differ per table; this generic path is validated by the DB.
  let q = (db.from(t) as unknown as ReturnType<SylloClient["from"]>).update(patch as never).eq("id", id);
  if (expected !== undefined) q = q.eq("version", expected);
  const res = await q.select("*").maybeSingle();
  if (res.error) throw toRepositoryError(res.error, `${t}.update`);
  if (!res.data) {
    throw new RepositoryError(expected !== undefined ? "stale_version" : "not_found", `${t}: changed or missing`, { operation: `${t}.update` });
  }
  return res.data as Row;
}

export function createSupabaseRepos(db: SylloClient): RepoAdapter {
  return {
    async create(entity, id, payload, idempotencyKey) {
      switch (entity) {
        case "task":
          return (await createTask(db, { ...(payload as object), id, idempotency_key: idempotencyKey } as never)) as Row;
        case "subtask":
          return (await createSubtask(db, { ...(payload as object), id } as never)) as Row;
        case "study_session":
          return (await createStudySession(db, { ...(payload as object), id } as never)) as Row;
        case "event":
          return (await createCalendarEvent(db, { ...(payload as object), id } as never)) as Row;
        default: {
          const t = table(entity);
          const res = await (db.from(t) as unknown as ReturnType<SylloClient["from"]>).insert({ ...payload, id } as never).select("*").single();
          if (res.error) throw toRepositoryError(res.error, `${t}.create`);
          return res.data as Row;
        }
      }
    },
    async update(entity, id, patch, expectedVersion) {
      if (entity === "task") {
        const { _lockEditedFields, ...rest } = patch as Row & { _lockEditedFields?: boolean };
        return (await updateTask(db, id, rest as never, { expectedVersion, lockEditedFields: _lockEditedFields ?? true })) as Row;
      }
      if (entity === "subtask") return (await updateSubtask(db, id, patch as never)) as Row;
      return updateWithVersion(db, table(entity), id, patch, expectedVersion);
    },
    async remove(entity, id) {
      if (entity === "task") await softDeleteTask(db, id);
      else if (entity === "subtask") await deleteSubtask(db, id);
      else if (entity === "study_session") await softDeleteStudySession(db, id);
      else if (entity === "event") await softDeleteCalendarEvent(db, id);
      else {
        const t = table(entity);
        const res = await (db.from(t) as unknown as ReturnType<SylloClient["from"]>).delete().eq("id", id);
        if (res.error) throw toRepositoryError(res.error, `${t}.delete`);
      }
    },
    async get(entity, id) {
      const t = table(entity);
      const res = await (db.from(t) as unknown as ReturnType<SylloClient["from"]>).select("*").eq("id", id).maybeSingle();
      if (res.error) throw toRepositoryError(res.error, `${t}.get`);
      return (res.data as Row | null) ?? null;
    },
  };
}
