/**
 * Environment access. Public values must be referenced as literal `process.env.NEXT_PUBLIC_*`
 * expressions so Next.js can inline them into client bundles.
 * Server-only secrets live in `lib/env.server.ts`.
 */

export interface PublicSupabaseEnv {
  url: string;
  anonKey: string;
}

/** Returns the public Supabase config, or null when it is not configured. */
export function getPublicSupabaseEnv(): PublicSupabaseEnv | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (!url || !anonKey) return null;
  try {
    new URL(url);
  } catch {
    return null;
  }
  return { url, anonKey };
}

export function isSupabaseConfigured(): boolean {
  return getPublicSupabaseEnv() !== null;
}

/** Canonical public URL of the web app (used for auth redirects). */
export function getSiteUrl(): string {
  const explicit = process.env.APP_WEB_URL?.trim() || process.env.NEXT_PUBLIC_APP_WEB_URL?.trim();
  if (explicit) return explicit.replace(/\/$/, "");
  const vercel = process.env.VERCEL_URL?.trim();
  if (vercel) return `https://${vercel}`;
  return "http://localhost:3000";
}

/** The marketing site (legal pages live there). */
export function getMarketingUrl(): string {
  return (process.env.APP_MARKETING_URL?.trim() || "http://localhost:3001").replace(/\/$/, "");
}

/**
 * Demo mode: only when explicitly enabled AND not a production build/runtime.
 * Demo data lives in supabase/seed and is flagged `profiles.is_demo = true`.
 */
export function isDemoModeEnabled(): boolean {
  return process.env.SYLLO_DEMO_MODE === "true" && process.env.NODE_ENV !== "production";
}

/**
 * Legal documents live on the marketing site.
 * TODO(stage2): confirm the paths with the SYLLO-website routes (src/app/[lang]/…).
 */
export function getLegalUrl(kind: "terms" | "privacy", locale: string): string {
  return `${getMarketingUrl()}/${locale}/${kind}`;
}
