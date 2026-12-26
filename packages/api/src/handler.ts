import { z } from "zod";
import { ApiError, errorResponse, jsonResponse, type ApiErrorCode } from "./errors";
import { clientIp, noopRateLimiter, rateLimitHeaders, type RateLimiter, type RateLimitRule } from "./rate-limit";
import { createLogger, type Logger } from "./logging";
import { getRequestId } from "./request-id";
import { timingSafeEqualString } from "./crypto";

export type AuthMode = "public" | "user" | "cron" | "webhook";

/** Verified identity extracted from a Supabase access token. */
const AI_ERROR_KEYS: Record<string, string> = {
  not_configured: "notConfigured",
  timeout: "timeout",
  rate_limited: "rateLimited",
  provider_unavailable: "providerUnavailable",
  invalid_request: "invalidRequest",
  content_filtered: "contentFiltered",
  invalid_output: "invalidOutput",
  aborted: "aborted",
};

/** Duck-typed so @syllo/api does not depend on @syllo/ai at the handler level. */
function isAiError(error: unknown): error is Error & { code: string; retryable: boolean } {
  return error instanceof Error && (error.name === "AiProviderError" || error.name === "AiUnavailableError") && typeof (error as { code?: unknown }).code === "string";
}

export interface AuthenticatedUser {
  id: string;
  email: string | null;
  role: string;
  aal: string | null;
  sessionId: string | null;
  isAnonymous: boolean;
  /** Raw verified JWT claims (amr, app_metadata…). Never log this object. */
  claims: Record<string, unknown>;
}

export interface ResolvedSession<TClient> {
  user: AuthenticatedUser;
  /** A Supabase client scoped to this user (RLS applies). */
  supabase: TClient;
  accessToken: string;
  via: "cookie" | "bearer";
}

export interface ApiDependencies<TClient> {
  /**
   * Resolves the caller from a cookie session or `Authorization: Bearer`. Returns null when the
   * request is anonymous / the token is invalid. Throw `ApiError("requires_configuration")` when
   * the backend is not configured.
   */
  resolveSession(request: Request): Promise<ResolvedSession<TClient> | null>;
  rateLimiter?: RateLimiter;
  logger?: Logger;
  /** Shared secret for `auth: "cron"` routes (sent as `Authorization: Bearer <secret>`). */
  cronSecret?: () => string | undefined;
  /**
   * Extra origins (besides the request's own) allowed to send cookie-authenticated unsafe requests,
   * e.g. the canonical app URL behind a proxy. Bearer-token requests are not affected.
   */
  allowedOrigins?: () => readonly string[];
  /** Rate limit for `auth: "user"` routes with an unsafe method (POST/PUT/PATCH/DELETE) that set none. */
  defaultRateLimit?: RateLimitOption;
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function originOf(value: string): string | null {
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

/**
 * CSRF guard for cookie sessions: a browser always sends `Origin` on cross-origin POST/PUT/PATCH/
 * DELETE (and modern ones send `Sec-Fetch-Site`). Requests without either come from non-browser
 * clients, which cannot ride on a victim's cookies, so they pass.
 */
export function isSameOriginRequest(request: Request, allowed: readonly string[] = []): boolean {
  const origin = request.headers.get("origin");
  if (origin) {
    if (origin === "null") return false;
    const o = originOf(origin);
    if (!o) return false;
    const own = originOf(request.url);
    return o === own || allowed.some((a) => originOf(a) === o);
  }
  const site = request.headers.get("sec-fetch-site");
  if (site) return site === "same-origin" || site === "none";
  return true;
}

export type RouteParams = Record<string, string | string[] | undefined>;

interface BaseContext<TInput> {
  request: Request;
  input: TInput;
  params: RouteParams;
  requestId: string;
  logger: Logger;
}

export type UserContext<TInput, TClient> = BaseContext<TInput> & ResolvedSession<TClient>;
export type WebhookContext<TInput> = BaseContext<TInput> & { rawBody: string };

export type ContextFor<A extends AuthMode, TInput, TClient> = A extends "user"
  ? UserContext<TInput, TClient>
  : A extends "webhook"
    ? WebhookContext<TInput>
    : BaseContext<TInput>;

export type InputSource = "json" | "query" | "none";

export interface RateLimitOption extends RateLimitRule {
  /** Key the window by the authenticated user (default for `auth: "user"`) or client IP. */
  by?: "user" | "ip";
}

export interface HandlerOptions<A extends AuthMode, S extends z.ZodType | undefined, TClient> {
  /** Stable route name used in logs and rate-limit keys, e.g. "account.delete". */
  name: string;
  auth: A;
  schema?: S;
  /** Where the input comes from. Defaults to "query" for GET/HEAD/DELETE without body, "json" otherwise. */
  input?: InputSource;
  /** Max accepted request body in bytes (default 1 MiB). */
  maxBodyBytes?: number;
  /**
   * Error details for a body over `maxBodyBytes`, e.g. `{ reason: "use_direct_upload", messageKey }`
   * so clients know to switch to POST /api/v1/uploads instead of retrying.
   */
  bodyTooLarge?: { reason: string; messageKey?: string; message?: string };
  rateLimit?: RateLimitOption;
  /** Required for `auth: "webhook"`: verify the signature of the raw body. */
  verifyWebhook?: (request: Request, rawBody: string) => boolean | Promise<boolean>;
  handler: (ctx: ContextFor<A, S extends z.ZodType ? z.output<S> : undefined, TClient>) => unknown | Promise<unknown>;
}

export type RouteHandler = (request: Request, context?: { params?: Promise<RouteParams> | RouteParams }) => Promise<Response>;

const DEFAULT_MAX_BODY = 1024 * 1024;

const MESSAGES: Partial<Record<ApiErrorCode, string>> = {
  unauthorized: "Authentication required.",
  validation_failed: "The request is invalid.",
  rate_limited: "Too many requests. Please try again shortly.",
  internal: "The server hit an unexpected error. Try again in a moment.",
};

async function readBody(request: Request, maxBytes: number, hint?: { reason: string; messageKey?: string; message?: string }): Promise<string> {
  const tooLarge = () =>
    new ApiError("validation_failed", hint?.message ?? "Request body is too large.", {
      details: { reason: hint?.reason ?? "body_too_large", maxBytes, ...(hint?.messageKey ? { messageKey: hint.messageKey } : {}) },
    });
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > maxBytes) throw tooLarge();
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > maxBytes) throw tooLarge();
  return text;
}

function queryToObject(url: URL): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const key of new Set(url.searchParams.keys())) {
    const all = url.searchParams.getAll(key);
    out[key] = all.length > 1 ? all : (all[0] ?? "");
  }
  return out;
}

function zodDetails(error: z.ZodError): Record<string, unknown> {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.length ? issue.path.map(String).join(".") : "_root";
    if (!(key in fields)) fields[key] = issue.message;
  }
  return { fields };
}

function withHeaders(response: Response, headers: Record<string, string>): Response {
  for (const [k, v] of Object.entries(headers)) {
    if (!response.headers.has(k)) {
      try {
        response.headers.set(k, v);
      } catch {
        // Immutable headers (e.g. Response.redirect) — rebuild.
        const copy = new Response(response.body, response);
        copy.headers.set(k, v);
        response = copy;
      }
    }
  }
  return response;
}

export function createApi<TClient>(deps: ApiDependencies<TClient>) {
  const limiter = deps.rateLimiter ?? noopRateLimiter;
  const rootLogger = deps.logger ?? createLogger();

  function createHandler<A extends AuthMode, S extends z.ZodType | undefined = undefined>(
    options: HandlerOptions<A, S, TClient>,
  ): RouteHandler {
    if (options.auth === "webhook" && !options.verifyWebhook) {
      throw new Error(`Route "${options.name}" uses auth "webhook" but has no verifyWebhook`);
    }

    return async (request, routeContext) => {
      const started = Date.now();
      const requestId = getRequestId(request.headers);
      const logger = rootLogger.child({ requestId, route: options.name, method: request.method });
      const extraHeaders: Record<string, string> = { "x-request-id": requestId };
      let userId: string | undefined;

      try {
        const params = (await routeContext?.params) ?? {};

        const method = request.method.toUpperCase();
        const unsafe = !SAFE_METHODS.has(method);
        // Pre-auth (IP) rate limit. Unsafe user routes without their own rule get the default.
        const rl = options.rateLimit ?? (options.auth === "user" && unsafe ? deps.defaultRateLimit : undefined);
        const limitByUser = rl && (rl.by ?? (options.auth === "user" ? "user" : "ip")) === "user";
        if (rl && !limitByUser) {
          const res = await limiter.consume(`${options.name}:ip:${clientIp(request.headers)}`, rl);
          Object.assign(extraHeaders, rateLimitHeaders(res));
          if (!res.allowed) throw new ApiError("rate_limited", MESSAGES.rate_limited!);
        }

        let session: ResolvedSession<TClient> | null = null;
        let rawBody: string | undefined;

        if (options.auth === "user") {
          session = await deps.resolveSession(request);
          if (!session) throw new ApiError("unauthorized", MESSAGES.unauthorized!);
          userId = session.user.id;
          if (session.via === "cookie" && unsafe && !isSameOriginRequest(request, deps.allowedOrigins?.() ?? [])) {
            throw new ApiError("forbidden", "Cross-site request refused.", { details: { reason: "cross_site" } });
          }
        } else if (options.auth === "cron") {
          const secret = deps.cronSecret?.();
          if (!secret) throw new ApiError("requires_configuration", "CRON_SECRET is not configured.");
          const header = request.headers.get("authorization") ?? "";
          const provided = header.startsWith("Bearer ") ? header.slice(7) : "";
          if (!(await timingSafeEqualString(provided, secret))) throw new ApiError("unauthorized", MESSAGES.unauthorized!);
        } else if (options.auth === "webhook") {
          rawBody = await readBody(request, options.maxBodyBytes ?? DEFAULT_MAX_BODY, options.bodyTooLarge);
          const ok = await options.verifyWebhook!(request, rawBody);
          if (!ok) throw new ApiError("unauthorized", "Invalid webhook signature.");
        }

        if (rl && limitByUser && session) {
          const res = await limiter.consume(`${options.name}:user:${session.user.id}`, rl);
          Object.assign(extraHeaders, rateLimitHeaders(res));
          if (!res.allowed) throw new ApiError("rate_limited", MESSAGES.rate_limited!);
        }

        // Input.
        let input: unknown = undefined;
        if (options.schema) {
          const source: InputSource =
            options.input ?? (method === "GET" || method === "HEAD" ? "query" : "json");
          let raw: unknown = {};
          if (source === "query") {
            raw = queryToObject(new URL(request.url));
          } else if (source === "json") {
            const text = rawBody ?? (await readBody(request, options.maxBodyBytes ?? DEFAULT_MAX_BODY, options.bodyTooLarge));
            if (text.trim().length > 0) {
              const type = request.headers.get("content-type") ?? "";
              if (!rawBody && !type.toLowerCase().includes("application/json")) {
                throw new ApiError("validation_failed", "Expected an application/json body.", {
                  details: { reason: "unsupported_content_type" },
                });
              }
              try {
                raw = JSON.parse(text);
              } catch {
                throw new ApiError("validation_failed", "Malformed JSON body.", { details: { reason: "malformed_json" } });
              }
            }
          }
          const parsed = await options.schema.safeParseAsync(raw);
          if (!parsed.success) {
            throw new ApiError("validation_failed", MESSAGES.validation_failed!, { details: zodDetails(parsed.error) });
          }
          input = parsed.data;
        }

        const base = { request, input, params, requestId, logger };
        const ctx =
          options.auth === "user"
            ? { ...base, ...session! }
            : options.auth === "webhook"
              ? { ...base, rawBody: rawBody ?? "" }
              : base;

        const result = await options.handler(ctx as never);
        const response = result instanceof Response ? result : jsonResponse({ data: result ?? null });
        const final = withHeaders(response, extraHeaders);
        logger.info("request", { status: final.status, durationMs: Date.now() - started, userId });
        return final;
      } catch (error) {
        let apiError: ApiError;
        if (error instanceof ApiError) {
          apiError = error;
        } else if (error instanceof z.ZodError) {
          apiError = new ApiError("validation_failed", MESSAGES.validation_failed!, { details: zodDetails(error) });
        } else if (isAiError(error)) {
          // Provider failures (timeouts, 5xx, rejected requests) are an honest "unavailable", not a crash.
          logger.warn("ai provider error", { error, userId });
          const code = error.code === "rate_limited" ? "rate_limited" : error.code === "not_configured" ? "requires_configuration" : "unavailable";
          apiError = new ApiError(code, "The AI service could not complete this request.", { details: { reason: error.code, messageKey: `ai.errors.${AI_ERROR_KEYS[error.code] ?? "providerUnavailable"}`, retryable: error.retryable } });
        } else {
          logger.error("unhandled error", { error, userId });
          apiError = new ApiError("internal", MESSAGES.internal!);
        }
        const response = errorResponse(apiError.code, apiError.message, {
          requestId,
          ...(apiError.details ? { details: apiError.details } : {}),
          headers: { ...extraHeaders, ...apiError.headers },
        });
        const level = apiError.status >= 500 ? "error" : "info";
        logger[level]("request", { status: response.status, code: apiError.code, durationMs: Date.now() - started, userId });
        return response;
      }
    };
  }

  return { createHandler };
}

/** Convenience for handlers that need a non-200 status or custom headers. */
export function json<T>(data: T, init: { status?: number; headers?: Record<string, string> } = {}): Response {
  return jsonResponse({ data }, init);
}
