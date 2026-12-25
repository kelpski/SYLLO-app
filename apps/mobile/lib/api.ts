/**
 * Fetch wrapper for the Werloo server API (`EXPO_PUBLIC_API_URL` + `/api/v1`).
 *
 * - Sends `Authorization: Bearer <supabase access token>`; on 401 refreshes once and retries.
 * - Optional `Idempotency-Key` header (used by the offline mutation queue).
 * - Distinguishes `offline` (no connectivity, via NetInfo) from `unavailable` (server down).
 * - Never fabricates responses: when the API URL is missing it throws `requires_configuration`.
 */
import NetInfo from "@react-native-community/netinfo";

import { ApiError, errorFromResponse } from "./apiErrors";
import { env } from "./env";
import { getSupabase } from "./supabase";

export { ApiError, isApiError, type ApiErrorCode } from "./apiErrors";

export interface ApiRequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined | null>;
  idempotencyKey?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  /** Skip the bearer token (public endpoints such as health). */
  anonymous?: boolean;
  headers?: Record<string, string>;
}

const DEFAULT_TIMEOUT_MS = 20_000;

export async function isOnline(): Promise<boolean> {
  const state = await NetInfo.fetch();
  // `isInternetReachable` is null while unknown — treat unknown as online and let fetch decide.
  return state.isConnected !== false && state.isInternetReachable !== false;
}

function buildUrl(path: string, query?: ApiRequestOptions["query"]): string {
  if (!env.apiUrl) {
    throw new ApiError(
      "requires_configuration",
      "The Werloo server URL is not configured (EXPO_PUBLIC_API_URL).",
    );
  }
  const clean = path.startsWith("/") ? path : `/${path}`;
  const url = new URL(`${env.apiUrl}/api/v1${clean}`);
  for (const [k, v] of Object.entries(query ?? {})) {
    if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
  }
  return url.toString();
}

async function token(forceRefresh: boolean): Promise<string | null> {
  const supabase = getSupabase();
  if (!supabase) return null;
  if (forceRefresh) {
    const { data } = await supabase.auth.refreshSession();
    return data.session?.access_token ?? null;
  }
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

async function send(path: string, opts: ApiRequestOptions, forceRefresh: boolean): Promise<Response> {
  const url = buildUrl(path, opts.query);
  const headers: Record<string, string> = { Accept: "application/json", ...opts.headers };
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  if (opts.idempotencyKey) headers["Idempotency-Key"] = opts.idempotencyKey;
  if (!opts.anonymous) {
    const t = await token(forceRefresh);
    if (!t) throw new ApiError("unauthorized", "You are signed out.", 401);
    headers.Authorization = `Bearer ${t}`;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), opts.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const onAbort = () => controller.abort();
  opts.signal?.addEventListener("abort", onAbort);
  try {
    return await fetch(url, {
      method: opts.method ?? (opts.body === undefined ? "GET" : "POST"),
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      signal: controller.signal,
    });
  } catch (e) {
    if (opts.signal?.aborted) throw e;
    if (controller.signal.aborted) throw new ApiError("timeout", "The request timed out.");
    if (!(await isOnline())) throw new ApiError("offline", "You're offline.");
    throw new ApiError("unavailable", "The Werloo server could not be reached.");
  } finally {
    clearTimeout(timeout);
    opts.signal?.removeEventListener("abort", onAbort);
  }
}

async function parseBody(res: Response): Promise<unknown> {
  if (res.status === 204) return undefined;
  const text = await res.text();
  if (!text) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

/** Performs an API request and returns the parsed JSON body, or throws `ApiError`. */
export async function apiFetch<T = unknown>(path: string, opts: ApiRequestOptions = {}): Promise<T> {
  let res = await send(path, opts, false);
  if (res.status === 401 && !opts.anonymous) res = await send(path, opts, true);
  const body = await parseBody(res);
  if (!res.ok) throw errorFromResponse(res.status, body, res.headers);
  return body as T;
}

/** Unwraps the `{ data }` success envelope used by every `/api/v1` route. */
export async function apiData<T>(path: string, opts: ApiRequestOptions = {}): Promise<T> {
  const body = await apiFetch<{ data?: T } | T>(path, opts);
  return body && typeof body === "object" && "data" in (body as object) ? ((body as { data: T }).data) : (body as T);
}

export const api = {
  get: <T>(path: string, opts?: Omit<ApiRequestOptions, "method" | "body">) => apiData<T>(path, { ...opts, method: "GET" }),
  post: <T>(path: string, body?: unknown, opts?: Omit<ApiRequestOptions, "method" | "body">) =>
    apiData<T>(path, { ...opts, method: "POST", body }),
  patch: <T>(path: string, body?: unknown, opts?: Omit<ApiRequestOptions, "method" | "body">) =>
    apiData<T>(path, { ...opts, method: "PATCH", body }),
  delete: <T>(path: string, body?: unknown, opts?: Omit<ApiRequestOptions, "method" | "body">) =>
    apiData<T>(path, { ...opts, method: "DELETE", body }),
};
