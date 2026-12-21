import "server-only";

export function getServiceRoleKey(): string | null {
  return process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || null;
}

export function getCronSecret(): string | undefined {
  return process.env.CRON_SECRET?.trim() || undefined;
}

/** Credentials of the fictional demo student (supabase/seed). Development only. */
export function getDemoCredentials(): { email: string; password: string } | null {
  const email = process.env.SYLLO_DEMO_EMAIL?.trim();
  const password = process.env.SYLLO_DEMO_PASSWORD?.trim();
  if (!email || !password) return null;
  return { email, password };
}
