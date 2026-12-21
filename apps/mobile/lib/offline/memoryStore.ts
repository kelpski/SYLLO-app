import type { CacheEntry, CacheStore, Mutation, QueueStore } from "./types";

/** In-memory QueueStore (tests, web preview). */
export class MemoryQueueStore implements QueueStore {
  private rows = new Map<string, Mutation>();
  private seq = 0;

  async add(m: Omit<Mutation, "seq">): Promise<Mutation> {
    const existing = this.rows.get(m.id);
    if (existing) return { ...existing };
    const row: Mutation = { ...m, seq: ++this.seq };
    this.rows.set(row.id, row);
    return { ...row };
  }
  async list(userId: string): Promise<Mutation[]> {
    return [...this.rows.values()]
      .filter((r) => r.userId === userId)
      .sort((a, b) => a.seq - b.seq)
      .map((r) => ({ ...r }));
  }
  async get(id: string): Promise<Mutation | null> {
    const r = this.rows.get(id);
    return r ? { ...r } : null;
  }
  async update(id: string, patch: Partial<Omit<Mutation, "id" | "seq">>): Promise<void> {
    const r = this.rows.get(id);
    if (r) this.rows.set(id, { ...r, ...patch });
  }
  async remove(id: string): Promise<void> {
    this.rows.delete(id);
  }
  async resetInFlight(userId: string): Promise<void> {
    for (const r of this.rows.values()) if (r.userId === userId && r.status === "in_flight") r.status = "pending";
  }
  async clearUser(userId: string): Promise<void> {
    for (const [id, r] of this.rows) if (r.userId === userId) this.rows.delete(id);
  }
}

export class MemoryCacheStore implements CacheStore {
  private rows = new Map<string, CacheEntry<unknown>>();
  private k = (u: string, key: string) => `${u}\u0000${key}`;
  async get<T>(userId: string, key: string): Promise<CacheEntry<T> | null> {
    return (this.rows.get(this.k(userId, key)) as CacheEntry<T> | undefined) ?? null;
  }
  async set<T>(userId: string, key: string, value: T, updatedAt = Date.now()): Promise<void> {
    this.rows.set(this.k(userId, key), { value, updatedAt });
  }
  async remove(userId: string, key: string): Promise<void> {
    this.rows.delete(this.k(userId, key));
  }
  async clearUser(userId: string): Promise<void> {
    for (const k of this.rows.keys()) if (k.startsWith(`${userId}\u0000`)) this.rows.delete(k);
  }
}
