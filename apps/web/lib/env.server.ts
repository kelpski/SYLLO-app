import "server-only";

export function getServiceRoleKey(): string | null {
  return process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || null;
}

export function getCronSecret(): string | undefined {
  return process.env.CRON_SECRET?.trim() || undefined;
}

/** Seeded fictional demo student (supabase/seed/seed.sql). Never exists in production. */
export const SEEDED_DEMO_ACCOUNT = { email: "demo@syllo.dev", password: "syllo-demo-2026" } as const;

/**
 * Credentials of the fictional demo student. Development only: callers must also check
 * isDemoModeEnabled(). SYLLO_DEMO_EMAIL / SYLLO_DEMO_PASSWORD override the seeded defaults.
 */
export function getDemoCredentials(): { email: string; password: string } | null {
  if (process.env.NODE_ENV === "production") return null;
  return {
    email: process.env.SYLLO_DEMO_EMAIL?.trim() || SEEDED_DEMO_ACCOUNT.email,
    password: process.env.SYLLO_DEMO_PASSWORD?.trim() || SEEDED_DEMO_ACCOUNT.password,
  };
}
