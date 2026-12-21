import type { MessageRef } from "./types";

/** The provider cannot be used in this deployment (flag off, not configured, or planned). */
export class IntegrationUnavailableError extends Error {
  override readonly name = "IntegrationUnavailableError";
  readonly provider: string;
  readonly messageKey: string;
  readonly availability: "unavailable" | "requires_configuration" | "planned";
  constructor(provider: string, availability: "unavailable" | "requires_configuration" | "planned", reason: MessageRef) {
    super(`${provider} integration is ${availability}`);
    this.provider = provider;
    this.availability = availability;
    this.messageKey = reason.key;
  }
}

export type IntegrationErrorCode = "auth_expired" | "auth_revoked" | "rate_limited" | "not_found" | "provider_error" | "invalid_response" | "sync_token_invalid";

export class IntegrationError extends Error {
  override readonly name = "IntegrationError";
  readonly code: IntegrationErrorCode;
  readonly status: number | null;
  readonly retryable: boolean;
  constructor(message: string, code: IntegrationErrorCode, status: number | null = null) {
    super(message);
    this.code = code;
    this.status = status;
    this.retryable = code === "rate_limited" || code === "provider_error";
  }
  get messageKey(): string {
    return `integrations.errors.${this.code}`;
  }
}

export function errorFromStatus(status: number, body: string, provider: string): IntegrationError {
  if (status === 401) return new IntegrationError(`${provider}: unauthorised`, "auth_expired", status);
  if (status === 403 && /rateLimit|quota/i.test(body)) return new IntegrationError(`${provider}: rate limited`, "rate_limited", status);
  if (status === 403) return new IntegrationError(`${provider}: forbidden`, "auth_revoked", status);
  if (status === 404) return new IntegrationError(`${provider}: not found`, "not_found", status);
  if (status === 410) return new IntegrationError(`${provider}: sync token invalid`, "sync_token_invalid", status);
  if (status === 429) return new IntegrationError(`${provider}: rate limited`, "rate_limited", status);
  if (status === 400 && /invalid_grant/.test(body)) return new IntegrationError(`${provider}: grant revoked`, "auth_revoked", status);
  return new IntegrationError(`${provider}: HTTP ${status}`, "provider_error", status);
}
