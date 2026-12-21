import { isApiErrorBody, type ApiErrorCode, type ApiSuccessBody } from "./errors";

/** Error thrown by {@link createApiClient} for non-2xx responses. */
export class ApiClientError extends Error {
  constructor(
    readonly code: ApiErrorCode | "network_error" | "invalid_response",
    message: string,
    readonly status: number,
    readonly details?: Record<string, unknown>,
    readonly requestId?: string,
  ) {
    super(message);
    this.name = "ApiClientError";
  }
}

export interface ApiClientOptions {
  baseUrl: string;
  /** Returns the current Supabase access token (mobile) or null to rely on cookies (web). */
  getAccessToken?: () => Promise<string | null> | string | null;
  fetch?: typeof fetch;
}

/** Minimal typed client for `/api/v1`, shared by web and mobile. */
export function createApiClient(options: ApiClientOptions) {
  const doFetch = options.fetch ?? fetch;
  async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = { accept: "application/json" };
    const token = await options.getAccessToken?.();
    if (token) headers.authorization = `Bearer ${token}`;
    if (body !== undefined) headers["content-type"] = "application/json";
    let res: Response;
    try {
      res = await doFetch(new URL(path, options.baseUrl).toString(), {
        method,
        headers,
        body: body === undefined ? null : JSON.stringify(body),
        credentials: "include",
      });
    } catch (cause) {
      throw new ApiClientError("network_error", cause instanceof Error ? cause.message : "Network error", 0);
    }
    const json: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      if (isApiErrorBody(json)) {
        throw new ApiClientError(json.error.code, json.error.message, res.status, json.error.details, json.error.requestId);
      }
      throw new ApiClientError("invalid_response", `Unexpected ${res.status} response`, res.status);
    }
    return (json as ApiSuccessBody<T> | null)?.data as T;
  }
  return {
    get: <T>(path: string) => request<T>("GET", path),
    post: <T>(path: string, body?: unknown) => request<T>("POST", path, body),
    patch: <T>(path: string, body?: unknown) => request<T>("PATCH", path, body),
    delete: <T>(path: string, body?: unknown) => request<T>("DELETE", path, body),
  };
}
