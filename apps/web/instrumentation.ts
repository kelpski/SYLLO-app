/**
 * Server and edge monitoring (Next.js instrumentation hook). Sentry starts only when
 * NEXT_PUBLIC_SENTRY_DSN is set; without it `register` returns immediately and
 * `onRequestError` does nothing, so builds and runs never depend on Sentry.
 */
import type { Instrumentation } from "next";

export async function register(): Promise<void> {
  if (!process.env.NEXT_PUBLIC_SENTRY_DSN) return;
  const [Sentry, { sentryOptions }] = await Promise.all([import("@sentry/nextjs"), import("./lib/monitoring/sentry-options")]);
  Sentry.init(sentryOptions(process.env.NEXT_RUNTIME === "edge" ? "edge" : "server"));
}

export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  if (!process.env.NEXT_PUBLIC_SENTRY_DSN) return;
  const Sentry = await import("@sentry/nextjs");
  // The request (headers, path) is scrubbed by beforeSend: no cookies, auth headers or query strings.
  Sentry.captureRequestError(error, request, context);
};
