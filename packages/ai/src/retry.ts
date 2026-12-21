import { AiProviderError } from "./errors";

export interface RetryOptions {
  /** Number of retries after the first attempt. */
  maxRetries: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  /** Injected for tests. */
  sleep?: (ms: number) => Promise<void>;
  /** Injected for tests; returns [0, 1). */
  random?: () => number;
  signal?: AbortSignal | undefined;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Full-jitter exponential backoff, honouring a provider `retryAfterMs` hint when present. */
export function backoffDelay(attempt: number, opts: RetryOptions, retryAfterMs?: number): number {
  const base = opts.baseDelayMs ?? 400;
  const max = opts.maxDelayMs ?? 8_000;
  const random = opts.random ?? Math.random;
  const exp = Math.min(max, base * 2 ** attempt);
  const jittered = Math.round(exp / 2 + random() * (exp / 2));
  return retryAfterMs !== undefined ? Math.min(max, Math.max(jittered, retryAfterMs)) : jittered;
}

/** Retries `fn` for retryable `AiProviderError`s only. */
export async function withRetry<T>(fn: (attempt: number) => Promise<T>, opts: RetryOptions): Promise<T> {
  const sleep = opts.sleep ?? defaultSleep;
  let attempt = 0;
  for (;;) {
    try {
      return await fn(attempt);
    } catch (error) {
      const retryable = error instanceof AiProviderError && error.retryable;
      if (!retryable || attempt >= opts.maxRetries || opts.signal?.aborted) throw error;
      await sleep(backoffDelay(attempt, opts, (error as AiProviderError).retryAfterMs));
      attempt += 1;
    }
  }
}

/** Creates an AbortSignal that aborts after `timeoutMs` or when the parent aborts. */
export function timeoutSignal(timeoutMs: number, parent?: AbortSignal): { signal: AbortSignal; dispose: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error("timeout")), timeoutMs);
  const onAbort = () => controller.abort(parent?.reason);
  if (parent) {
    if (parent.aborted) controller.abort(parent.reason);
    else parent.addEventListener("abort", onAbort, { once: true });
  }
  return {
    signal: controller.signal,
    dispose: () => {
      clearTimeout(timer);
      parent?.removeEventListener("abort", onAbort);
    },
  };
}
