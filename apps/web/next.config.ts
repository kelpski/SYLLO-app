import type { NextConfig } from "next";
import { staticSecurityHeaders } from "./lib/security/headers";

const nextConfig: NextConfig = {
  // Lets parallel dev/build runs use separate output folders (e.g. NEXT_DIST_DIR=.next-study).
  distDir: process.env.NEXT_DIST_DIR || ".next",
  reactStrictMode: true,
  // Feature message catalogues are read from disk at runtime (lib/i18n/overlay.server.ts).
  outputFileTracingIncludes: { "/**/*": ["./messages/*.json"] },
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

export default nextConfig;
