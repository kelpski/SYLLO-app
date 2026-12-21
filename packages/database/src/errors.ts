/** Stable error codes surfaced by every repository function. */
export type RepositoryErrorCode =
  | "not_found"
  | "conflict"
  | "stale_version"
  | "forbidden"
  | "unauthenticated"
  | "validation"
  | "invalid_reference"
  | "network"
  | "unknown";

/** Minimal shape of a PostgREST / Supabase error. */
export interface PostgrestLikeError {
  message: string;
  code?: string | null;
  details?: string | null;
  hint?: string | null;
}

export class RepositoryError extends Error {
  readonly code: RepositoryErrorCode;
  /** Underlying Postgres/PostgREST code, e.g. "23505" or "PGRST116". */
  readonly dbCode: string | null;
  readonly details: string | null;
  readonly operation: string;

  constructor(
    code: RepositoryErrorCode,
    message: string,
    options: { operation: string; dbCode?: string | null; details?: string | null; cause?: unknown },
  ) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = "RepositoryError";
    this.code = code;
    this.operation = options.operation;
    this.dbCode = options.dbCode ?? null;
    this.details = options.details ?? null;
  }
}

export function isRepositoryError(value: unknown): value is RepositoryError {
  return value instanceof RepositoryError;
}

/** Maps a Postgres SQLSTATE / PostgREST error code to a repository error code. */
export function classifyDbCode(dbCode: string | null | undefined, message = ""): RepositoryErrorCode {
  switch (dbCode) {
    case "23505":
    case "23P01":
      return "conflict";
    case "42501":
      return "forbidden";
    case "23503":
      return "invalid_reference";
    case "23502":
    case "23514":
    case "22P02":
    case "22007":
    case "22008":
    case "22001":
    case "22003":
    case "22023":
    case "PGRST204":
      return "validation";
    case "PGRST116":
      return "not_found";
    case "PGRST301":
    case "PGRST302":
      return "unauthenticated";
    default:
      if (/fetch failed|network|Failed to fetch|ECONN|ETIMEDOUT/i.test(message)) return "network";
      return "unknown";
  }
}

export function toRepositoryError(error: PostgrestLikeError, operation: string): RepositoryError {
  return new RepositoryError(classifyDbCode(error.code, error.message), error.message, {
    operation,
    dbCode: error.code ?? null,
    details: error.details ?? null,
    cause: error,
  });
}

/** Returns `data` or throws a RepositoryError. `null` data is reported as not_found. */
export function unwrap<R extends { data: unknown; error: PostgrestLikeError | null }>(
  result: R,
  operation: string,
): NonNullable<R["data"]> {
  if (result.error) throw toRepositoryError(result.error, operation);
  if (result.data === null || result.data === undefined) {
    throw new RepositoryError("not_found", `${operation}: no rows`, { operation });
  }
  return result.data as NonNullable<R["data"]>;
}

/** Like unwrap, but `null` data is a valid result (maybeSingle). */
export function unwrapMaybe<R extends { data: unknown; error: PostgrestLikeError | null }>(
  result: R,
  operation: string,
): NonNullable<R["data"]> | null {
  if (result.error) throw toRepositoryError(result.error, operation);
  return (result.data ?? null) as NonNullable<R["data"]> | null;
}

/** Throws on error for statements whose result rows are not needed. */
export function assertOk(result: { error: PostgrestLikeError | null }, operation: string): void {
  if (result.error) throw toRepositoryError(result.error, operation);
}
