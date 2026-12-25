import { API_ERROR_CODES as SERVER_ERROR_CODES } from "@syllo/api/errors";

import { emitSubscriptionRequired } from "./billing/upgradeBus";

/**
 * Typed error model for the Werloo server API (`apps/web` → `/api/v1/*`). Pure (no RN imports)
 * so it can be unit-tested and reused by the offline sync engine.
 *
 * Server envelope (docs/deployment/web.md §6): `{ "error": { "code", "message", "details?", "requestId" } }`.
 * Server codes come from `@syllo/api/errors` (`API_ERROR_CODES`); `offline`, `timeout` and
 * `unknown` are client-only additions.
 */
export const API_ERROR_CODES = [...SERVER_ERROR_CODES, "offline", "timeout", "unknown"] as const;
export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

export class ApiError extends Error {
  override readonly name = "ApiError";
  constructor(
    readonly code: ApiErrorCode,
    message: string,
    readonly status: number | null = null,
    readonly details: unknown = undefined,
    readonly retryAfterMs: number | null = null,
    readonly requestId: string | null = null,
  ) {
    super(message);
  }

  /** Transient failures that the offline queue should retry with backoff. */
  get retryable(): boolean {
    return (
      this.code === "offline" ||
      this.code === "timeout" ||
      this.code === "rate_limited" ||
      this.code === "unavailable" ||
      this.code === "internal"
    );
  }
}

export function isApiError(e: unknown): e is ApiError {
  return e instanceof ApiError;
}

function isKnownCode(code: unknown): code is ApiErrorCode {
  return typeof code === "string" && (API_ERROR_CODES as readonly string[]).includes(code);
}

export function codeFromStatus(status: number): ApiErrorCode {
  if (status === 401) return "unauthorized";
  if (status === 402) return "subscription_required";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 409) return "conflict";
  if (status === 400 || status === 422) return "validation_failed";
  if (status === 429) return "rate_limited";
  if (status === 501) return "requires_configuration";
  if (status === 503 || status === 502 || status === 504) return "unavailable";
  if (status >= 500) return "internal";
  return "unknown";
}

/** `Retry-After` header: seconds or an HTTP date. */
export function parseRetryAfter(value: string | null, now = Date.now()): number | null {
  if (!value) return null;
  const secs = Number(value);
  if (Number.isFinite(secs)) return Math.max(0, secs * 1000);
  const date = Date.parse(value);
  return Number.isNaN(date) ? null : Math.max(0, date - now);
}

export function errorFromResponse(
  status: number,
  body: unknown,
  headers: { get(name: string): string | null },
): ApiError {
  const envelope =
    body && typeof body === "object" && "error" in body ? (body as { error: unknown }).error : undefined;
  const e = envelope && typeof envelope === "object" ? (envelope as Record<string, unknown>) : undefined;
  const code = isKnownCode(e?.code) ? e.code : codeFromStatus(status);
  // Pro-only endpoint: let the app show the calm upgrade sheet (wherever the call came from).
  if (code === "subscription_required") emitSubscriptionRequired(typeof e?.details === "object" && e?.details && "feature" in e.details ? String((e.details as { feature: unknown }).feature) : null);
  const message = typeof e?.message === "string" ? e.message : `Request failed (${status})`;
  return new ApiError(
    code,
    message,
    status,
    e?.details,
    parseRetryAfter(headers.get("retry-after")),
    typeof e?.requestId === "string" ? e.requestId : headers.get("x-request-id"),
  );
}
