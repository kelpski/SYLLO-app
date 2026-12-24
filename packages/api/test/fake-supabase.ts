/**
 * Minimal in-memory stand-in for a Supabase client (PostgREST subset) used by unit tests.
 * With `asUser`, every read/write is restricted to rows whose user_id equals that user (RLS).
 */
type Row = Record<string, unknown>;
type Filter = (r: Row) => boolean;

const UNIQUE: Record<string, string[][]> = {
  notifications: [["user_id", "dedupe_key"]],
  tasks: [["user_id", "idempotency_key"]],
  calendar_events: [["connection_id", "external_calendar_id", "external_event_id"]],
  ai_action_logs: [["confirmation_token"]],
  billing_events: [["provider", "provider_event_id"]],
  subscriptions: [["provider", "provider_subscription_id"]],
  subscription_entitlements: [["user_id", "entitlement", "source"]],
  billing_customers: [["user_id", "provider"], ["provider", "provider_customer_id"]],
};

const DEFAULTS: Record<string, Row> = {
  tasks: { status: "todo", progress_percent: 0, tags: [], locked_fields: [], deleted_at: null, manual_priority: null, priority_level: null, priority_score: null, priority_explanation: null, original_instructions: null, description: null, notes: null, subject_id: null, due_date: null, due_time: null, estimated_minutes: null, actual_minutes: null, difficulty: null, importance: null, completed_at: null, archived_at: null, source: "manual", source_external_id: null, idempotency_key: null, task_type: "homework", version: 1 },
  study_sessions: { status: "planned", is_locked: false, is_flexible: true, deleted_at: null, plan_version_id: null, task_id: null, subject_id: null, title: null, actual_minutes: null },
  import_candidates: { status: "pending", selected: true, confirmed_task_id: null },
  import_batches: { status: "uploaded", storage_paths: [], retain_upload: false, original_deleted_at: null, confirmed_at: null },
  notifications: { status: "scheduled" },
  ai_action_logs: { status: "previewed" },
  study_plan_versions: { accepted_at: null, superseded_at: null, input_snapshot: {} },
  subscriptions: { plan: "pro", cancel_at_period_end: false, grace_period_ends_at: null, ended_at: null, canceled_at: null, current_period_start: null, current_period_end: null, provider_event_at: null, metadata: {}, billing_interval: null },
  subscription_entitlements: { is_active: true, expires_at: null, subscription_id: null },
  billing_events: { status: "received", error: null, processed_at: null },
};

export class FakeDb {
  tables: Record<string, Row[]> = {};
  failNext: string | null = null;
  constructor(seed: Record<string, Row[]> = {}) {
    for (const [k, v] of Object.entries(seed)) this.tables[k] = v.map((r) => ({ ...r }));
  }
  table(name: string) {
    return (this.tables[name] ??= []);
  }
  /** A client view: `userId` set → RLS emulation; null → service role. */
  client(userId: string | null = null) {
    const db = this;
    return {
      from: (table: string) => new Query(db, table, userId),
      rpc: async (name: string, args: Row) => {
        if (name === "increment_ai_usage") {
          const t = db.table("ai_usage");
          const row = t.find((r) => r.user_id === args.p_user_id && r.usage_date === args.p_usage_date && r.kind === args.p_kind);
          if (row) row.request_count = Number(row.request_count) + Number(args.p_requests ?? 1);
          else t.push({ id: crypto.randomUUID(), user_id: args.p_user_id, usage_date: args.p_usage_date, kind: args.p_kind, request_count: args.p_requests ?? 1 });
          return { data: null, error: null };
        }
        return { data: null, error: { message: `rpc ${name} not faked` } };
      },
      storage: {
        from: (bucket: string) => ({
          upload: async (path: string, body?: unknown) => {
            db.table(`storage:${bucket}`).push({ path, body });
            return { data: { path }, error: null };
          },
          download: async (path: string) => {
            const o = db.table(`storage:${bucket}`).find((x) => x.path === path);
            if (!o) return { data: null, error: { message: "Object not found" } };
            const body = o.body instanceof Uint8Array ? o.body : new Uint8Array(0);
            return { data: new Blob([body as unknown as ArrayBuffer]), error: null };
          },
          remove: async (paths: string[]) => {
            db.tables[`storage:${bucket}`] = db.table(`storage:${bucket}`).filter((o) => !paths.includes(o.path as string));
            return { data: [], error: null };
          },
          createSignedUrl: async (path: string) => ({ data: { signedUrl: `https://signed/${path}` }, error: null }),
        }),
      },
    } as never;
  }
}

class Query implements PromiseLike<{ data: unknown; error: unknown; count?: number }> {
  private filters: Filter[] = [];
  private op: "select" | "insert" | "update" | "delete" | "upsert" = "select";
  private payload: Row[] = [];
  private patch: Row = {};
  private onConflict: string[] | null = null;
  private ignoreDuplicates = false;
  private returning = false;
  private singleMode: "one" | "maybe" | null = null;
  private orderBy: Array<[string, boolean]> = [];
  private limitN: number | null = null;

  constructor(
    private db: FakeDb,
    private table: string,
    private userId: string | null,
  ) {}

  select(_cols?: string) {
    if (this.op !== "select") this.returning = true;
    return this;
  }
  insert(rows: Row | Row[]) {
    this.op = "insert";
    this.payload = Array.isArray(rows) ? rows : [rows];
    return this;
  }
  upsert(rows: Row | Row[], opts?: { onConflict?: string; ignoreDuplicates?: boolean }) {
    this.op = "upsert";
    this.payload = Array.isArray(rows) ? rows : [rows];
    this.onConflict = opts?.onConflict?.split(",") ?? ["id"];
    this.ignoreDuplicates = opts?.ignoreDuplicates === true;
    return this;
  }
  update(patch: Row) {
    this.op = "update";
    this.patch = patch;
    return this;
  }
  delete() {
    this.op = "delete";
    return this;
  }
  eq(c: string, v: unknown) {
    this.filters.push((r) => r[c] === v);
    return this;
  }
  neq(c: string, v: unknown) {
    this.filters.push((r) => r[c] !== v);
    return this;
  }
  in(c: string, v: unknown[]) {
    this.filters.push((r) => v.includes(r[c]));
    return this;
  }
  is(c: string, v: unknown) {
    this.filters.push((r) => (v === null ? r[c] === null || r[c] === undefined : r[c] === v));
    return this;
  }
  not(c: string, op: string, v: unknown) {
    if (op === "is") this.filters.push((r) => !(v === null ? r[c] === null || r[c] === undefined : r[c] === v));
    return this;
  }
  gt(c: string, v: string) {
    this.filters.push((r) => r[c] != null && String(r[c]) > v);
    return this;
  }
  gte(c: string, v: string) {
    this.filters.push((r) => r[c] != null && String(r[c]) >= v);
    return this;
  }
  lt(c: string, v: string) {
    this.filters.push((r) => r[c] != null && String(r[c]) < v);
    return this;
  }
  lte(c: string, v: string) {
    this.filters.push((r) => r[c] != null && String(r[c]) <= v);
    return this;
  }
  ilike(c: string, pattern: string) {
    const needle = pattern.replace(/%/g, "").toLowerCase();
    this.filters.push((r) => String(r[c] ?? "").toLowerCase().includes(needle));
    return this;
  }
  textSearch() {
    return this;
  }
  order(c: string, o?: { ascending?: boolean }) {
    this.orderBy.push([c, o?.ascending !== false]);
    return this;
  }
  limit(n: number) {
    this.limitN = n;
    return this;
  }
  maybeSingle() {
    this.singleMode = "maybe";
    return this;
  }
  single() {
    this.singleMode = "one";
    return this;
  }
  then<A, B>(onF?: ((v: { data: unknown; error: unknown }) => A | PromiseLike<A>) | null, onR?: ((e: unknown) => B | PromiseLike<B>) | null) {
    return Promise.resolve(this.run()).then(onF, onR);
  }

  private visible(r: Row) {
    return this.userId === null || r.user_id === this.userId;
  }

  private matches(rows: Row[]) {
    return rows.filter((r) => this.visible(r) && this.filters.every((f) => f(r)));
  }

  private conflictKeys(row: Row): string[][] {
    return UNIQUE[this.table] ?? [];
  }

  private run(): { data: unknown; error: unknown } {
    const t = this.db.table(this.table);
    if (this.db.failNext === this.table) {
      this.db.failNext = null;
      return { data: null, error: { message: "forced failure", code: "XX000" } };
    }
    let result: Row[];
    if (this.op === "select") {
      result = this.matches(t);
      for (const [c, asc] of [...this.orderBy].reverse()) result = [...result].sort((a, b) => (String(a[c] ?? "") < String(b[c] ?? "") ? -1 : String(a[c] ?? "") > String(b[c] ?? "") ? 1 : 0) * (asc ? 1 : -1));
      if (this.limitN !== null) result = result.slice(0, this.limitN);
    } else if (this.op === "insert" || this.op === "upsert") {
      result = [];
      for (const raw of this.payload) {
        const row: Row = { id: crypto.randomUUID(), created_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...(DEFAULTS[this.table] ?? {}), ...(this.userId ? { user_id: this.userId } : {}), ...raw };
        if (this.userId && row.user_id !== this.userId) return { data: null, error: { message: "new row violates row-level security", code: "42501" } };
        const keys = this.op === "upsert" ? [this.onConflict!] : this.conflictKeys(row);
        const clash = keys
          .map((k) => t.find((e) => k.every((c) => e[c] !== null && e[c] !== undefined && e[c] === row[c])))
          .find(Boolean);
        if (clash) {
          if (this.op === "upsert") {
            if (this.ignoreDuplicates) continue;
            Object.assign(clash, raw, { updated_at: new Date().toISOString() });
            result.push(clash);
            continue;
          }
          return { data: null, error: { message: "duplicate key", code: "23505" } };
        }
        t.push(row);
        result.push(row);
      }
    } else if (this.op === "update") {
      result = this.matches(t);
      for (const r of result) Object.assign(r, this.patch, { updated_at: new Date().toISOString(), version: Number(r.version ?? 1) + 1 });
      if (this.table === "tasks" && this.patch.status === "completed") for (const r of result) r.completed_at = new Date().toISOString();
    } else {
      result = this.matches(t);
      this.db.tables[this.table] = t.filter((r) => !result.includes(r));
    }
    const out = result.map((r) => ({ ...r }));
    if (this.op !== "select" && !this.returning) return { data: null, error: null };
    if (this.singleMode === "maybe") return { data: out[0] ?? null, error: null };
    if (this.singleMode === "one") return out[0] ? { data: out[0], error: null } : { data: null, error: { message: "no rows", code: "PGRST116" } };
    return { data: out, error: null };
  }

}
