import type { ActionLogEntry, ActionLogStore } from "./types";

/**
 * In-memory ActionLogStore — for tests, local development and the demo mode. Production uses
 * the `ai_action_logs` table (implemented in packages/api).
 */
export class InMemoryActionLogStore implements ActionLogStore {
  readonly entries = new Map<string, ActionLogEntry>();

  async insert(entry: ActionLogEntry): Promise<void> {
    if (this.entries.has(entry.id)) throw new Error(`duplicate action id ${entry.id}`);
    this.entries.set(entry.id, structuredClone(entry));
  }
  async update(id: string, userId: string, patch: Partial<Omit<ActionLogEntry, "id" | "userId">>): Promise<void> {
    const e = this.entries.get(id);
    if (!e || e.userId !== userId) return;
    this.entries.set(id, { ...e, ...structuredClone(patch) });
  }
  async get(id: string, userId: string): Promise<ActionLogEntry | null> {
    const e = this.entries.get(id);
    return e && e.userId === userId ? structuredClone(e) : null;
  }
  async findByConfirmationTokenHash(tokenHash: string, userId: string): Promise<ActionLogEntry | null> {
    for (const e of this.entries.values()) {
      if (e.confirmationTokenHash === tokenHash && e.userId === userId) return structuredClone(e);
    }
    return null;
  }
  async claimPendingConfirmation(id: string, userId: string): Promise<boolean> {
    const e = this.entries.get(id);
    if (!e || e.userId !== userId || e.status !== "pending_confirmation") return false;
    this.entries.set(id, { ...e, status: "executing" });
    return true;
  }
}
