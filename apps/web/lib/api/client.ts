"use client";

import { ApiClientError, createApiClient } from "@syllo/api/client";

/** Browser client for `/api/v1` (cookie session). */
export const api = createApiClient({ baseUrl: typeof window === "undefined" ? "http://localhost" : window.location.origin });

export { ApiClientError };

export interface ApiErrorInfo {
  code: string;
  /** i18n key to show. */
  messageKey: string;
  details?: Record<string, unknown> | undefined;
}

const CODE_KEYS: Record<string, string> = {
  requires_configuration: "apiErrors.requiresConfiguration",
  subscription_required: "apiErrors.subscriptionRequired",
  rate_limited: "apiErrors.rateLimited",
  network_error: "apiErrors.network",
  unauthorized: "apiErrors.unauthorized",
  not_found: "apiErrors.notFound",
  validation_failed: "apiErrors.validation",
  conflict: "apiErrors.conflict",
  unavailable: "apiErrors.unavailable",
};

export function apiErrorInfo(error: unknown): ApiErrorInfo {
  if (error instanceof ApiClientError) {
    return { code: error.code, messageKey: CODE_KEYS[error.code] ?? "apiErrors.generic", details: error.details };
  }
  return { code: "internal", messageKey: "apiErrors.generic" };
}

export const isConfigError = (e: unknown) => e instanceof ApiClientError && e.code === "requires_configuration";
