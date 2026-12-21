/**
 * Rate limiting. `RateLimiter` is pluggable so production can swap the in-memory limiter for a
 * shared store (e.g. Upstash Redis or a Postgres table) without touching handlers.
 *
 * NOTE: the in-memory limiter is per server instance. On serverless platforms each instance has
 * its own window, so it is a best-effort guard, not a hard global quota.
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
