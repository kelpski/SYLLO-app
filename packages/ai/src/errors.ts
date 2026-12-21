/**
 * Typed errors for the AI layer. Every error carries an i18n message key so callers can show
 * an honest, translated state instead of a raw provider message.
 */

export type AiErrorCode =
  | "not_configured"
  | "timeout"
  | "rate_limited"
  | "provider_unavailable"
  | "invalid_request"
  | "authentication"
  | "content_filtered"
  | "invalid_output"
  | "aborted"
  | "usage_limit_reached"
  | "unknown";

/** Thrown when AI is not configured (no API key) — never fake a response instead. */
export class AiUnavailableError extends Error {
  override readonly name = "AiUnavailableError";
  readonly code = "not_configured" as const;
  readonly messageKey = "ai.errors.notConfigured";
  constructor(message = "AI is not configured: OPENAI_API_KEY is missing.") {
    super(message);
  }
}

export interface AiProviderErrorOptions {
  code: AiErrorCode;
  retryable: boolean;
  status?: number | undefined;
  cause?: unknown;
  retryAfterMs?: number | undefined;
}

/** Wraps any failure coming from the model provider. */
export class AiProviderError extends Error {
  override readonly name = "AiProviderError";
  readonly code: AiErrorCode;
  readonly retryable: boolean;
  readonly status: number | undefined;
  readonly retryAfterMs: number | undefined;
  constructor(message: string, options: AiProviderErrorOptions) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.code = options.code;
    this.retryable = options.retryable;
    this.status = options.status;
    this.retryAfterMs = options.retryAfterMs;
  }

  get messageKey(): string {
    return aiErrorMessageKey(this.code);
  }
}

/** Raised when the model's output fails schema validation. */
export class AiOutputValidationError extends AiProviderError {
  readonly issues: unknown;
  constructor(message: string, issues: unknown) {
    super(message, { code: "invalid_output", retryable: true });
    this.issues = issues;
  }
}

export function aiErrorMessageKey(code: AiErrorCode): string {
  switch (code) {
    case "not_configured":
      return "ai.errors.notConfigured";
    case "timeout":
      return "ai.errors.timeout";
    case "rate_limited":
      return "ai.errors.rateLimited";
    case "provider_unavailable":
      return "ai.errors.providerUnavailable";
    case "invalid_request":
      return "ai.errors.invalidRequest";
    case "authentication":
      return "ai.errors.notConfigured";
    case "content_filtered":
      return "ai.errors.contentFiltered";
    case "invalid_output":
      return "ai.errors.invalidOutput";
    case "aborted":
      return "ai.errors.aborted";
    case "usage_limit_reached":
      return "ai.errors.usageLimitReached";
    default:
      return "ai.errors.unknown";
  }
}

export function isRetryableAiError(error: unknown): boolean {
  return error instanceof AiProviderError && error.retryable;
}
