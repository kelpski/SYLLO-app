/**
 * Reports an error caught by a React error boundary. No-op without NEXT_PUBLIC_SENTRY_DSN; the
 * SDK is loaded lazily so it never weighs on the first page load.
 */
export function reportClientError(error: unknown): void {
  if (!process.env.NEXT_PUBLIC_SENTRY_DSN) return;
  void import("@sentry/nextjs")
    .then((Sentry) => Sentry.captureException(error))
    // There is nowhere left to report a failure of the reporter itself.
    .catch(() => undefined);
}
