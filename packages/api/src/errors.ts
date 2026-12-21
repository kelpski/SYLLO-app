/** Stable, client-facing error codes. Never rename a value: mobile clients switch on them. */
export const API_ERROR_CODES = [
  "unauthorized",
  "forbidden",
  "validation_failed",
  "not_found",
  "rate_limited",
  "unavailable",
  "requires_configuration",
  "subscription_required",
  "conflict",
  "internal",
] as const;
export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

export const API_ERROR_STATUS: Readonly<Record<ApiErrorCode, number>> = {
  unauthorized: 401,
  forbidden: 403,
  validation_failed: 422,
  not_found: 404,
  rate_limited: 429,
  unavailable: 503,
  requires_configuration: 503,
  subscription_required: 402,
  conflict: 409,
  internal: 500,
};

export interface ApiErrorBody {
  error: {
    code: ApiErrorCode;
    message: string;
    /** Optional machine-readable detail, e.g. field errors or a sub-reason. Never secrets. */
    details?: Record<string, unknown>;
    requestId?: string;
  };
}

export interface ApiSuccessBody<T> {
  data: T;
}

export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number;
  readonly details?: Record<string, unknown>;
  readonly headers?: Record<string, string>;

  constructor(
    code: ApiErrorCode,
    message: string,
    options: { details?: Record<string, unknown>; headers?: Record<string, string>; cause?: unknown } = {},
  ) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = "ApiError";
    this.code = code;
    this.status = API_ERROR_STATUS[code];
    if (options.details) this.details = options.details;
    if (options.headers) this.headers = options.headers;
  }
}

export function isApiError(value: unknown): value is ApiError {
  return value instanceof ApiError;
}

export function isApiErrorBody(value: unknown): value is ApiErrorBody {
  if (!value || typeof value !== "object" || !("error" in value)) return false;
  const err = (value as { error: unknown }).error;
  return (
    !!err &&
    typeof err === "object" &&
    typeof (err as { code?: unknown }).code === "string" &&
    (API_ERROR_CODES as readonly string[]).includes((err as { code: string }).code)
  );
}

const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
};

export function jsonResponse(body: unknown, init: { status?: number; headers?: Record<string, string> } = {}): Response {
  return new Response(JSON.stringify(body), {
    status: init.status ?? 200,
    headers: { ...JSON_HEADERS, ...init.headers },
  });
}

export function errorResponse(
  code: ApiErrorCode,
  message: string,
  options: { requestId?: string; details?: Record<string, unknown>; headers?: Record<string, string> } = {},
): Response {
  const body: ApiErrorBody = { error: { code, message } };
  if (options.details) body.error.details = options.details;
  if (options.requestId) body.error.requestId = options.requestId;
  const headers: Record<string, string> = { ...options.headers };
  if (options.requestId) headers["x-request-id"] = options.requestId;
  return jsonResponse(body, { status: API_ERROR_STATUS[code], headers });
}
