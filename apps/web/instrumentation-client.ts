/**
 * Browser monitoring. Loads and starts Sentry only when NEXT_PUBLIC_SENTRY_DSN was set at build
 * time; otherwise this file compiles to nothing (the DSN is inlined, so the import is removed).
 */
if (process.env.NEXT_PUBLIC_SENTRY_DSN) {
  void Promise.all([import("@sentry/nextjs"), import("./lib/monitoring/sentry-options")])
    .then(([Sentry, { sentryOptions }]) => {
      Sentry.init(sentryOptions("client"));
    })
    // Monitoring is optional: if the SDK chunk fails to load, the app keeps working without it.
    .catch(() => undefined);
}
