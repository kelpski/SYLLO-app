/**
 * expo-sqlite implementation of the queue + snapshot cache.
 *
 * Why SQLite (not MMKV): it ships with Expo SDK 58 (no extra native dependency or Nitro
 * modules), gives transactional, crash-safe writes, ordered queries (`ORDER BY seq`) and
 * per-user deletes, and comfortably holds multi-MB snapshots. MMKV is faster for tiny
 * key-value reads but has no ordering/transactions, which the queue relies on.
 */
import * as SQLite from "expo-sqlite";

import type { CacheEntry, CacheStore, ConflictInfo, Mutation, MutationStatus, QueueStore } from "./types";

const DB_NAME = "syllo-offline.db";
const SCHEMA_VERSION = 1;

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

export function openOfflineDb(): Promise<SQLite.SQLiteDatabase> {
  dbPromise ??= (async () => {
    const db = await SQLite.openDatabaseAsync(DB_NAME);
    await db.execAsync("PRAGMA journal_mode = WAL;");
    const row = await db.getFirstAsync<{ user_version: number }>("PRAGMA user_version");
    const current = row?.user_version ?? 0;
    if (current < 1) {
      await db.withTransactionAsync(async () => {
        await db.execAsync(`
          CREATE TABLE IF NOT EXISTS mutation_queue (
            seq INTEGER PRIMARY KEY AUTOINCREMENT,
            id TEXT NOT NULL UNIQUE,
            user_id TEXT NOT NULL,
            entity TEXT NOT NULL,
            entity_id TEXT NOT NULL,
            op TEXT NOT NULL,
            payload TEXT NOT NULL,
            base_version INTEGER,
            status TEXT NOT NULL,
            attempts INTEGER NOT NULL DEFAULT 0,
            next_attempt_at INTEGER NOT NULL DEFAULT 0,
            last_error TEXT,
            last_error_code TEXT,
            conflict TEXT,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL
          );
          CREATE INDEX IF NOT EXISTS mutation_queue_user_seq ON mutation_queue (user_id, seq);
          CREATE TABLE IF NOT EXISTS cache_entries (
            user_id TEXT NOT NULL,
            key TEXT NOT NULL,
            value TEXT NOT NULL,
            updated_at INTEGER NOT NULL,
            PRIMARY KEY (user_id, key)
          );
        `);
      });
    }
    if (current !== SCHEMA_VERSION) await db.execAsync(`PRAGMA user_version = ${SCHEMA_VERSION}`);
    return db;
  })();
  return dbPromise;
}

interface MutationRow {
  seq: number;
  id: string;
  user_id: string;
  entity: string;
  entity_id: string;
  op: string;
  payload: string;
  base_version: number | null;
  status: string;
  attempts: number;
  next_attempt_at: number;
  last_error: string | null;
  last_error_code: string | null;
  conflict: string | null;
  created_at: number;
  updated_at: number;
}

function fromRow(r: MutationRow): Mutation {
  return {
    seq: r.seq,
    id: r.id,
    userId: r.user_id,
    entity: r.entity as Mutation["entity"],
    entityId: r.entity_id,
    op: r.op as Mutation["op"],
    payload: JSON.parse(r.payload) as Mutation["payload"],
    baseVersion: r.base_version,
    status: r.status as MutationStatus,
    attempts: r.attempts,
    nextAttemptAt: r.next_attempt_at,
    lastError: r.last_error,
    lastErrorCode: r.last_error_code,
    conflict: r.conflict ? (JSON.parse(r.conflict) as ConflictInfo) : null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

const COLUMN: Record<string, string> = {
  userId: "user_id",
  entity: "entity",
  entityId: "entity_id",
  op: "op",
  payload: "payload",
  baseVersion: "base_version",
  status: "status",
  attempts: "attempts",
  nextAttemptAt: "next_attempt_at",
  lastError: "last_error",
  lastErrorCode: "last_error_code",
  conflict: "conflict",
  createdAt: "created_at",
  updatedAt: "updated_at",
};

function toSqlValue(key: string, value: unknown): SQLite.SQLiteBindValue {
  if (key === "payload" || key === "conflict") return value == null ? null : JSON.stringify(value);
  return value as SQLite.SQLiteBindValue;
}

export class SqliteQueueStore implements QueueStore {
  async add(m: Omit<Mutation, "seq">): Promise<Mutation> {
    const db = await openOfflineDb();
    await db.runAsync(
      `INSERT OR IGNORE INTO mutation_queue
        (id, user_id, entity, entity_id, op, payload, base_version, status, attempts, next_attempt_at,
         last_error, last_error_code, conflict, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      m.id,
      m.userId,
      m.entity,
      m.entityId,
      m.op,
      JSON.stringify(m.payload),
      m.baseVersion,
      m.status,
      m.attempts,
      m.nextAttemptAt,
      m.lastError,
      m.lastErrorCode,
      m.conflict ? JSON.stringify(m.conflict) : null,
      m.createdAt,
      m.updatedAt,
    );
    const row = await db.getFirstAsync<MutationRow>("SELECT * FROM mutation_queue WHERE id = ?", m.id);
    if (!row) throw new Error("Failed to persist mutation.");
    return fromRow(row);
  }

  async list(userId: string): Promise<Mutation[]> {
    const db = await openOfflineDb();
    const rows = await db.getAllAsync<MutationRow>(
      "SELECT * FROM mutation_queue WHERE user_id = ? ORDER BY seq ASC",
      userId,
    );
    return rows.map(fromRow);
  }

  async get(id: string): Promise<Mutation | null> {
    const db = await openOfflineDb();
    const row = await db.getFirstAsync<MutationRow>("SELECT * FROM mutation_queue WHERE id = ?", id);
    return row ? fromRow(row) : null;
  }

  async update(id: string, patch: Partial<Omit<Mutation, "id" | "seq">>): Promise<void> {
    const entries = Object.entries(patch).filter(([k]) => k in COLUMN);
    if (entries.length === 0) return;
    const db = await openOfflineDb();
    const sets = entries.map(([k]) => `${COLUMN[k]} = ?`).join(", ");
    await db.runAsync(
      `UPDATE mutation_queue SET ${sets} WHERE id = ?`,
      ...entries.map(([k, v]) => toSqlValue(k, v)),
      id,
    );
  }

  async remove(id: string): Promise<void> {
    const db = await openOfflineDb();
    await db.runAsync("DELETE FROM mutation_queue WHERE id = ?", id);
  }

  async resetInFlight(userId: string): Promise<void> {
    const db = await openOfflineDb();
    await db.runAsync(
      "UPDATE mutation_queue SET status = 'pending' WHERE user_id = ? AND status = 'in_flight'",
      userId,
    );
  }

  async clearUser(userId: string): Promise<void> {
    const db = await openOfflineDb();
    await db.runAsync("DELETE FROM mutation_queue WHERE user_id = ?", userId);
  }
}

export class SqliteCacheStore implements CacheStore {
  async get<T>(userId: string, key: string): Promise<CacheEntry<T> | null> {
    const db = await openOfflineDb();
    const row = await db.getFirstAsync<{ value: string; updated_at: number }>(
      "SELECT value, updated_at FROM cache_entries WHERE user_id = ? AND key = ?",
      userId,
      key,
    );
    return row ? { value: JSON.parse(row.value) as T, updatedAt: row.updated_at } : null;
  }

  async set<T>(userId: string, key: string, value: T, updatedAt = Date.now()): Promise<void> {
    const db = await openOfflineDb();
    await db.runAsync(
      `INSERT INTO cache_entries (user_id, key, value, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (user_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      userId,
      key,
      JSON.stringify(value),
      updatedAt,
    );
  }

  async remove(userId: string, key: string): Promise<void> {
    const db = await openOfflineDb();
    await db.runAsync("DELETE FROM cache_entries WHERE user_id = ? AND key = ?", userId, key);
  }

  async clearUser(userId: string): Promise<void> {
    const db = await openOfflineDb();
    await db.runAsync("DELETE FROM cache_entries WHERE user_id = ?", userId);
  }
}
