/**
 * Rate limiting. `RateLimiter` is pluggable:
 * - `PostgresRateLimiter` (production): a fixed-window counter in Postgres
 *   (`consume_rate_limit()`, migration 0016) shared by every serverless instance. Keys are
 *   HMAC-SHA-256 digests, so no raw IP, email or user id is ever stored.
 * - `MemoryRateLimiter` (development, and the fallback when Postgres is unreachable): per
 *   server instance, so on serverless it is a best-effort guard, not a global quota.
 */
export interface RateLimitRule {
  /** Maximum requests allowed per window. */
  limit: number;
  /** Window length in milliseconds. */
  windowMs: number;
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  /** Epoch milliseconds at which the current window resets. */
  resetAt: number;
}

export interface RateLimiter {
  consume(key: string, rule: RateLimitRule): Promise<RateLimitResult>;
}

interface Bucket {
  count: number;
  resetAt: number;
}

export interface MemoryRateLimiterOptions {
  /** Maximum distinct keys kept in memory; the oldest entries are evicted first. */
  maxKeys?: number;
  now?: () => number;
}

/** Fixed-window counter with bounded memory. */
export class MemoryRateLimiter implements RateLimiter {
  private readonly buckets = new Map<string, Bucket>();
  private readonly maxKeys: number;
  private readonly now: () => number;

  constructor(options: MemoryRateLimiterOptions = {}) {
    this.maxKeys = options.maxKeys ?? 10_000;
    this.now = options.now ?? Date.now;
  }

  async consume(key: string, rule: RateLimitRule): Promise<RateLimitResult> {
    return this.consumeSync(key, rule);
  }

  consumeSync(key: string, rule: RateLimitRule): RateLimitResult {
    const now = this.now();
    let bucket = this.buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + rule.windowMs };
      this.buckets.delete(key);
      this.buckets.set(key, bucket);
      this.evict(now);
    }
    bucket.count += 1;
    const allowed = bucket.count <= rule.limit;
    return { allowed, limit: rule.limit, remaining: Math.max(0, rule.limit - bucket.count), resetAt: bucket.resetAt };
  }

  reset(key?: string): void {
    if (key === undefined) this.buckets.clear();
    else this.buckets.delete(key);
  }

  get size(): number {
    return this.buckets.size;
  }

  private evict(now: number): void {
    if (this.buckets.size <= this.maxKeys) return;
    for (const [k, b] of this.buckets) {
      if (b.resetAt <= now) this.buckets.delete(k);
    }
    // Map iteration is insertion order: drop the oldest until under the cap.
    for (const k of this.buckets.keys()) {
      if (this.buckets.size <= this.maxKeys) break;
      this.buckets.delete(k);
    }
  }
}

/** A limiter that never blocks (tests, or when a route opts out). */
export const noopRateLimiter: RateLimiter = {
  async consume(_key, rule) {
    return { allowed: true, limit: rule.limit, remaining: rule.limit, resetAt: Date.now() + rule.windowMs };
  },
};

export function rateLimitHeaders(result: RateLimitResult, now: number = Date.now()): Record<string, string> {
  const headers: Record<string, string> = {
    "ratelimit-limit": String(result.limit),
    "ratelimit-remaining": String(result.remaining),
    "ratelimit-reset": String(Math.max(0, Math.ceil((result.resetAt - now) / 1000))),
  };
  if (!result.allowed) headers["retry-after"] = headers["ratelimit-reset"]!;
  return headers;
}

/** Best-effort client IP from proxy headers (Vercel sets x-forwarded-for / x-real-ip). */
export function clientIp(headers: { get(name: string): string | null }): string {
  const forwarded = headers.get("x-forwarded-for");
  const first = forwarded?.split(",")[0]?.trim();
  return first || headers.get("x-real-ip")?.trim() || "unknown";
}

// ── Shared (Postgres) limiter ───────────────────────────────────────────────

/** One row returned by `public.consume_rate_limit(p_key, p_limit, p_window_seconds)`. */
export interface ConsumeRateLimitRow {
  allowed: boolean;
  remaining: number;
  reset_at: string;
  current_count?: number;
}

/**
 * Calls the `consume_rate_limit` RPC with the service role. Kept as a function so this package
 * does not depend on a particular Supabase client type, e.g.
 * `(args) => admin.rpc("consume_rate_limit", args)`.
 */
export type ConsumeRateLimitRpc = (args: { p_key: string; p_limit: number; p_window_seconds: number }) => PromiseLike<{
  data: ConsumeRateLimitRow[] | ConsumeRateLimitRow | null;
  error: { message: string; code?: string } | null;
}>;

export interface PostgresRateLimiterOptions {
  rpc: ConsumeRateLimitRpc;
  /**
   * HMAC key for the stored digests (server secret). Without one a plain SHA-256 is used, which
   * an attacker who reads the table could reverse for small key spaces such as IPv4 addresses.
   */
  secret?: string | null;
  /** Used when the database call fails, so an outage degrades to per-instance limits instead of no limits or a hard failure. */
  fallback?: RateLimiter;
  /** Told about database failures (already redacted: only the error code/message of the RPC). */
  onError?: (error: { message: string; code?: string }) => void;
  now?: () => number;
}

const HEX = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

/** HMAC-SHA-256 (or SHA-256 without a secret) of a rate-limit key, as 64 lowercase hex chars. */
export async function hashRateLimitKey(key: string, secret?: string | null): Promise<string> {
  const enc = new TextEncoder();
  if (secret) {
    const k = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    return HEX(new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(`syllo-rl:${key}`))));
  }
  return HEX(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(`syllo-rl:${key}`))));
}

/** Shared fixed-window limiter backed by `public.consume_rate_limit()` (see migration 0016). */
export class PostgresRateLimiter implements RateLimiter {
  private readonly fallback: RateLimiter;
  private readonly now: () => number;
  private hmacKey: ReturnType<typeof crypto.subtle.importKey> | null = null;

  constructor(private readonly options: PostgresRateLimiterOptions) {
    this.fallback = options.fallback ?? new MemoryRateLimiter();
    this.now = options.now ?? Date.now;
  }

  private async digest(key: string): Promise<string> {
    const secret = this.options.secret;
    if (!secret) return hashRateLimitKey(key, null);
    const enc = new TextEncoder();
    this.hmacKey ??= crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    return HEX(new Uint8Array(await crypto.subtle.sign("HMAC", await this.hmacKey, enc.encode(`syllo-rl:${key}`))));
  }

  async consume(key: string, rule: RateLimitRule): Promise<RateLimitResult> {
    const windowSeconds = Math.min(604_800, Math.max(1, Math.ceil(rule.windowMs / 1000)));
    const limit = Math.min(1_000_000, Math.max(1, Math.floor(rule.limit)));
    try {
      const { data, error } = await this.options.rpc({ p_key: await this.digest(key), p_limit: limit, p_window_seconds: windowSeconds });
      const row = Array.isArray(data) ? data[0] : data;
      if (error || !row) throw error ?? { message: "consume_rate_limit returned no row" };
      const resetAt = Date.parse(row.reset_at);
      return {
        allowed: Boolean(row.allowed),
        limit: rule.limit,
        remaining: Math.max(0, Number(row.remaining) || 0),
        resetAt: Number.isFinite(resetAt) ? resetAt : this.now() + rule.windowMs,
      };
    } catch (error) {
      const e = error as { message?: unknown; code?: unknown };
      this.options.onError?.({ message: typeof e?.message === "string" ? e.message : "rate limiter failed", ...(typeof e?.code === "string" ? { code: e.code } : {}) });
      return this.fallback.consume(key, rule);
    }
  }
}
