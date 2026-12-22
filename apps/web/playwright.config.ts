import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests against a real Supabase stack (`supabase start` + `supabase db reset`).
 * They are skipped unless E2E_SUPABASE_URL is set. Email confirmation must be disabled in the
 * local stack (the default for `supabase start`) so sign-up returns a session.
 *
 *   E2E_SUPABASE_URL=http://127.0.0.1:54321 E2E_SUPABASE_ANON_KEY=… pnpm --filter @syllo/web e2e
 */
const port = Number(process.env.E2E_PORT ?? 3100);
const baseURL = process.env.E2E_BASE_URL ?? `http://localhost:${port}`;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: { baseURL, locale: "en-GB", timezoneId: "Europe/Riga", trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer:
    process.env.E2E_SUPABASE_URL && !process.env.E2E_BASE_URL
      ? {
          command: `pnpm build && pnpm exec next start --port ${port}`,
          url: `${baseURL}/api/v1/health`,
          timeout: 300_000,
          reuseExistingServer: true,
          env: {
            NEXT_PUBLIC_SUPABASE_URL: process.env.E2E_SUPABASE_URL,
            NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.E2E_SUPABASE_ANON_KEY ?? "",
            APP_WEB_URL: baseURL,
          },
        }
      : undefined,
});
