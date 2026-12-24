/**
 * Public runtime configuration. Only `EXPO_PUBLIC_*` variables are inlined into the bundle,
 * and they must be referenced statically (no dynamic `process.env[name]`).
 */
import Constants from "expo-constants";

function clean(value: string | undefined): string | undefined {
  const v = value?.trim();
  return v ? v.replace(/\/+$/, "") : undefined;
}

export const env = {
  supabaseUrl: clean(process.env.EXPO_PUBLIC_SUPABASE_URL),
  supabaseAnonKey: clean(process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY),
  apiUrl: clean(process.env.EXPO_PUBLIC_API_URL),
  sentryDsn: clean(process.env.EXPO_PUBLIC_SENTRY_DSN),
  /** Marketing site (Terms / Privacy pages). */
  marketingUrl: clean(process.env.EXPO_PUBLIC_MARKETING_URL) ?? "https://kelpski.github.io/zerrlo-website",
  revenueCatIosKey: clean(process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY),
  revenueCatAndroidKey: clean(process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY),
  appVariant: (Constants.expoConfig?.extra?.appVariant as string | undefined) ?? "development",
  appGroup: (Constants.expoConfig?.extra?.appGroup as string | undefined) ?? "group.app.zerrlo.shared",
  widgetsEnabled: Boolean(Constants.expoConfig?.extra?.widgetsEnabled),
  shareIntentEnabled: Boolean(Constants.expoConfig?.extra?.shareIntentEnabled),
  /** Development-only demo sign-in (also requires __DEV__). */
  demoMode: process.env.EXPO_PUBLIC_DEMO_MODE === "true",
} as const;

export interface ConfigIssue {
  variable: string;
  reason: string;
}

/** Missing configuration that blocks sign-in. Shown verbatim on the "configuration required" screen. */
export function getConfigIssues(): ConfigIssue[] {
  const issues: ConfigIssue[] = [];
  if (!env.supabaseUrl) issues.push({ variable: "EXPO_PUBLIC_SUPABASE_URL", reason: "Supabase project URL" });
  if (!env.supabaseAnonKey)
    issues.push({ variable: "EXPO_PUBLIC_SUPABASE_ANON_KEY", reason: "Supabase anonymous (public) key" });
  return issues;
}

export const isSupabaseConfigured = getConfigIssues().length === 0;
/** The Zerrlo server API (apps/web) is optional for sign-in but needed for AI, imports and sync. */
export const isApiConfigured = Boolean(env.apiUrl);
