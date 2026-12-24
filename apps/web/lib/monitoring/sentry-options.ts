/**
 * Shared Sentry options for the browser, Node and edge runtimes. Sentry is enabled only when
 * NEXT_PUBLIC_SENTRY_DSN is set; without it nothing is initialised or sent and the SDK is not
 * even loaded in the browser (see instrumentation-client.ts).
 *
 * Privacy defaults (Zerrlo's users are minors): no default PII, no session replay, no local
 * variables, conservative sampling, and every event/breadcrumb goes through `scrub.ts`.
 */
import { scrubBreadcrumb, scrubEvent } from "./scrub";

/** `process.env.NEXT_PUBLIC_*` must be written literally so Next inlines it into client bundles. */
export function sentryDsn(): string | undefined {
  return process.env.NEXT_PUBLIC_SENTRY_DSN?.trim() || undefined;
}

export function isSentryEnabled(): boolean {
  return Boolean(sentryDsn());
}

/** Parses a sample rate in [0, 1]; anything else falls back to the default. */
export function sampleRate(value: string | undefined, fallback: number): number {
  if (value === undefined || value.trim() === "") return fallback;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 && n <= 1 ? n : fallback;
}

const IGNORE_ERRORS = [
  // Next.js control flow, not failures.
  "NEXT_REDIRECT",
  "NEXT_NOT_FOUND",
  "NEXT_HTTP_ERROR_FALLBACK",
  // Browser noise.
  "ResizeObserver loop limit exceeded",
  "ResizeObserver loop completed with undelivered notifications",
  "AbortError",
];

export function sentryOptions(runtime: "client" | "server" | "edge") {
  return {
    dsn: sentryDsn(),
    enabled: isSentryEnabled(),
    environment: process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT?.trim() || process.env.NEXT_PUBLIC_VERCEL_ENV || process.env.NODE_ENV,
    // Errors: everything by default (lower it if volume grows). Traces: off unless configured.
    sampleRate: sampleRate(process.env.NEXT_PUBLIC_SENTRY_ERROR_SAMPLE_RATE, 1),
    tracesSampleRate: sampleRate(process.env.NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE, 0),
    sendDefaultPii: false,
    maxBreadcrumbs: 30,
    maxValueLength: 1000,
    normalizeDepth: 5,
    ignoreErrors: IGNORE_ERRORS,
    // Never attach request bodies or local variables, whatever an integration defaults to.
    ...(runtime === "server" ? { includeLocalVariables: false } : {}),
    beforeSend: scrubEvent,
    beforeSendTransaction: scrubEvent,
    beforeBreadcrumb: scrubBreadcrumb,
  };
}
