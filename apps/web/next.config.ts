import { withSentryConfig } from "@sentry/nextjs/config";
import type { NextConfig } from "next";
import { staticSecurityHeaders } from "./lib/security/headers";

const nextConfig: NextConfig = {
  // Lets parallel dev/build runs use separate output folders (e.g. NEXT_DIST_DIR=.next-study).
  distDir: process.env.NEXT_DIST_DIR || ".next",
  reactStrictMode: true,
  // Feature message catalogues are read from disk at runtime (lib/i18n/overlay.server.ts).
  outputFileTracingIncludes: { "/**/*": ["./messages/*.json", "./app/icon.svg"] },
  poweredByHeader: false,
  transpilePackages: [
    "@syllo/api",
    "@syllo/auth",
    "@syllo/types",
    // Stage 2 packages (listed now so importing them needs no config change).
    "@syllo/database",
    "@syllo/design-tokens",
    "@syllo/ui",
    "@syllo/i18n",
    "@syllo/utils",
    "@syllo/planning-engine",
    "@syllo/ai",
    "@syllo/integrations",
    "@syllo/notifications",
  ],
  async headers() {
    return [{ source: "/:path*", headers: staticSecurityHeaders() }];
  },
};

/**
 * Sentry's build-time integration only when monitoring is configured (NEXT_PUBLIC_SENTRY_DSN at
 * build time). Without a DSN the plain config is exported, so builds never depend on Sentry.
 * Source maps are uploaded (and then deleted from the output, so they are never served) only when
 * SENTRY_AUTH_TOKEN, SENTRY_ORG and SENTRY_PROJECT are set.
 */
const sentryUpload = Boolean(process.env.SENTRY_AUTH_TOKEN && process.env.SENTRY_ORG && process.env.SENTRY_PROJECT);

export default process.env.NEXT_PUBLIC_SENTRY_DSN
  ? withSentryConfig(nextConfig, {
      ...(process.env.SENTRY_ORG ? { org: process.env.SENTRY_ORG } : {}),
      ...(process.env.SENTRY_PROJECT ? { project: process.env.SENTRY_PROJECT } : {}),
      ...(process.env.SENTRY_AUTH_TOKEN ? { authToken: process.env.SENTRY_AUTH_TOKEN } : {}),
      silent: !process.env.CI,
      telemetry: false,
      sourcemaps: sentryUpload ? { deleteSourcemapsAfterUpload: true } : { disable: true },
      widenClientFileUpload: sentryUpload,
      // The client SDK is loaded lazily in instrumentation-client.ts (no router-transition hook).
      suppressOnRouterTransitionStartWarning: true,
    })
  : nextConfig;
