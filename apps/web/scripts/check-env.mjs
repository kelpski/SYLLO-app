#!/usr/bin/env node
/**
 * Validates the web app's environment before a production build or start.
 *
 *   node scripts/check-env.mjs            # checks process.env
 *   node scripts/check-env.mjs --strict   # enforce even outside production
 *
 * Enforced (exit 1 on errors) when VERCEL_ENV=production, SYLLO_REQUIRE_ENV=1, --strict, or
 * NODE_ENV=production at `next start`. Elsewhere (local builds, previews) it only prints
 * warnings, so a build without any env vars still works. SYLLO_SKIP_ENV_CHECK=1 skips it.
 *
 * It NEVER prints values: only variable names and what is wrong with them.
 * The list mirrors docs/deployment/GO_LIVE.md §6.
 */

const env = process.env;
const args = new Set(process.argv.slice(2));

if (env.SYLLO_SKIP_ENV_CHECK === "1") process.exit(0);

const enforce =
  args.has("--strict") || env.SYLLO_REQUIRE_ENV === "1" || env.VERCEL_ENV === "production" || (args.has("--start") && env.NODE_ENV === "production");

const errors = [];
const warnings = [];
const val = (name) => (env[name] ?? "").trim();
const has = (name) => val(name).length > 0;

function base64Bytes(value) {
  try {
    return Buffer.from(value.replace(/-/g, "+").replace(/_/g, "/"), "base64").length;
  } catch {
    return 0;
  }
}

/** Role claim of a legacy Supabase JWT key (anon / service_role), or null for other formats. */
function jwtRole(value) {
  const parts = value.split(".");
  if (parts.length !== 3) return null;
  try {
    return JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")).role ?? null;
  } catch {
    return null;
  }
}

function httpsUrl(name, { required }) {
  if (!has(name)) {
    (required ? errors : warnings).push(`${name} is not set.`);
    return;
  }
  let u;
  try {
    u = new URL(val(name));
  } catch {
    errors.push(`${name} is not a valid URL.`);
    return;
  }
  if (u.protocol !== "https:") errors.push(`${name} must use https:// in production.`);
  if (/^(localhost|127\.|0\.0\.0\.0|\[::1\])/.test(u.hostname)) errors.push(`${name} points at localhost.`);
}

// ── Required ────────────────────────────────────────────────────────────────
httpsUrl("NEXT_PUBLIC_SUPABASE_URL", { required: true });
if (!has("NEXT_PUBLIC_SUPABASE_ANON_KEY")) errors.push("NEXT_PUBLIC_SUPABASE_ANON_KEY is not set.");
else {
  const role = jwtRole(val("NEXT_PUBLIC_SUPABASE_ANON_KEY"));
  if (role && role !== "anon") errors.push(`NEXT_PUBLIC_SUPABASE_ANON_KEY is a "${role}" key. Use the anon/publishable key; the service-role key must never be public.`);
  if (val("NEXT_PUBLIC_SUPABASE_ANON_KEY").startsWith("sb_secret_")) errors.push("NEXT_PUBLIC_SUPABASE_ANON_KEY is a secret key. Use the publishable key.");
}
if (!has("SUPABASE_SERVICE_ROLE_KEY")) errors.push("SUPABASE_SERVICE_ROLE_KEY is not set (account deletion, webhooks, cron, AI and the shared rate limiter need it).");
else {
  const role = jwtRole(val("SUPABASE_SERVICE_ROLE_KEY"));
  if (role && role !== "service_role") errors.push(`SUPABASE_SERVICE_ROLE_KEY is a "${role}" key, not the service-role key.`);
  if (val("SUPABASE_SERVICE_ROLE_KEY") === val("NEXT_PUBLIC_SUPABASE_ANON_KEY")) errors.push("SUPABASE_SERVICE_ROLE_KEY equals the anon key.");
}
httpsUrl("APP_WEB_URL", { required: true });
httpsUrl("APP_MARKETING_URL", { required: true });
if (!has("CRON_SECRET")) errors.push("CRON_SECRET is not set (reminders and the retention purge will not run).");
else if (val("CRON_SECRET").length < 32) errors.push("CRON_SECRET is shorter than 32 characters. Generate one with: openssl rand -hex 32");

// ── Feature groups: optional, but all-or-nothing ────────────────────────────
if (!has("OPENAI_API_KEY")) warnings.push("OPENAI_API_KEY is not set: the assistant, image import and AI study tools show “not configured”.");
if (has("OPENAI_BASE_URL")) httpsUrl("OPENAI_BASE_URL", { required: false });

if (!has("INTEGRATION_TOKEN_ENCRYPTION_KEY")) warnings.push("INTEGRATION_TOKEN_ENCRYPTION_KEY is not set: Google Calendar connections are disabled.");
else if (base64Bytes(val("INTEGRATION_TOKEN_ENCRYPTION_KEY")) !== 32) errors.push("INTEGRATION_TOKEN_ENCRYPTION_KEY must be 32 random bytes, base64-encoded (openssl rand -base64 32).");
if (has("INTEGRATION_TOKEN_ENCRYPTION_KEY_PREVIOUS") && base64Bytes(val("INTEGRATION_TOKEN_ENCRYPTION_KEY_PREVIOUS")) !== 32) errors.push("INTEGRATION_TOKEN_ENCRYPTION_KEY_PREVIOUS must be 32 bytes, base64-encoded.");

const group = (label, names) => {
  const set = names.filter(has);
  if (set.length > 0 && set.length < names.length) errors.push(`${label}: set all of ${names.join(", ")} (missing: ${names.filter((n) => !has(n)).join(", ")}).`);
  return set.length === names.length;
};
if (group("Google Calendar", ["GOOGLE_CALENDAR_CLIENT_ID", "GOOGLE_CALENDAR_CLIENT_SECRET"]) && !has("INTEGRATION_TOKEN_ENCRYPTION_KEY")) {
  errors.push("Google Calendar is configured but INTEGRATION_TOKEN_ENCRYPTION_KEY is not.");
}
const stripe = group("Stripe", ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "STRIPE_PRICE_PRO_MONTHLY", "STRIPE_PRICE_PRO_YEARLY"]);
if (!stripe) warnings.push("Stripe is not (fully) configured: web checkout shows “payments are not set up”.");
if (stripe && env.VERCEL_ENV === "production" && val("STRIPE_SECRET_KEY").startsWith("sk_test_")) warnings.push("STRIPE_SECRET_KEY is a test-mode key in production.");
if (has("STRIPE_WEBHOOK_SECRET") && !val("STRIPE_WEBHOOK_SECRET").startsWith("whsec_")) errors.push("STRIPE_WEBHOOK_SECRET should start with whsec_ (the endpoint's signing secret).");
if (!has("REVENUECAT_WEBHOOK_AUTH")) warnings.push("REVENUECAT_WEBHOOK_AUTH is not set: app-store purchases cannot unlock Pro.");
else if (val("REVENUECAT_WEBHOOK_AUTH").replace(/^Bearer\s+/i, "").length < 24) errors.push("REVENUECAT_WEBHOOK_AUTH is shorter than 24 characters.");
if (has("REVENUECAT_WEBHOOK_AUTH") && !has("REVENUECAT_SECRET_API_KEY")) warnings.push("REVENUECAT_SECRET_API_KEY is not set: deleted accounts keep their RevenueCat subscriber record.");
if (has("REVENUECAT_EVENT_MAX_AGE_HOURS") && !(Number(val("REVENUECAT_EVENT_MAX_AGE_HOURS")) > 0)) errors.push("REVENUECAT_EVENT_MAX_AGE_HOURS must be a positive number of hours.");
if (!has("EXPO_ACCESS_TOKEN")) warnings.push("EXPO_ACCESS_TOKEN is not set: required if Expo enhanced push security is on.");
if (!has("NEXT_PUBLIC_SENTRY_DSN")) warnings.push("NEXT_PUBLIC_SENTRY_DSN is not set: no error monitoring.");
else httpsUrl("NEXT_PUBLIC_SENTRY_DSN", { required: false });
for (const n of ["NEXT_PUBLIC_SENTRY_ERROR_SAMPLE_RATE", "NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE"]) {
  if (has(n) && !(Number(val(n)) >= 0 && Number(val(n)) <= 1)) errors.push(`${n} must be a number between 0 and 1.`);
}

// ── Never in production ─────────────────────────────────────────────────────
if (env.SYLLO_DEMO_MODE === "true") warnings.push("SYLLO_DEMO_MODE=true is ignored in production; remove it.");
if (env.SYLLO_RATE_LIMIT_STORE === "memory") warnings.push("SYLLO_RATE_LIMIT_STORE=memory: rate limits are per instance only.");

// Secrets must never be exposed through NEXT_PUBLIC_* (they are compiled into browser JavaScript).
const SECRET_SHAPES = [/^sk_(live|test)_/, /^rk_(live|test)_/, /^whsec_/, /^sb_secret_/, /^sk-[A-Za-z0-9_-]{20,}/];
const secretValues = ["SUPABASE_SERVICE_ROLE_KEY", "OPENAI_API_KEY", "STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "CRON_SECRET", "INTEGRATION_TOKEN_ENCRYPTION_KEY", "REVENUECAT_WEBHOOK_AUTH", "REVENUECAT_SECRET_API_KEY", "GOOGLE_CALENDAR_CLIENT_SECRET", "SENTRY_AUTH_TOKEN"]
  .filter(has)
  .map(val);
for (const [name, raw] of Object.entries(env)) {
  if (!name.startsWith("NEXT_PUBLIC_") || !raw) continue;
  const v = raw.trim();
  if (SECRET_SHAPES.some((re) => re.test(v)) || jwtRole(v) === "service_role" || secretValues.includes(v)) {
    errors.push(`${name} holds a secret. NEXT_PUBLIC_* values are sent to every browser; move it to a server-only variable and rotate it.`);
  }
}

// ── Report ──────────────────────────────────────────────────────────────────
const label = enforce ? "production" : "non-production (warnings only)";
if (errors.length === 0 && warnings.length === 0) {
  console.log(`✓ Werloo env check (${label}): all good.`);
  process.exit(0);
}
console.log(`Werloo env check (${label}):`);
for (const e of errors) console.log(`  ✗ ${e}`);
for (const w of warnings) console.log(`  ! ${w}`);
if (errors.length && enforce) {
  console.log(`\n${errors.length} problem(s) must be fixed before going live. See docs/deployment/GO_LIVE.md.`);
  process.exit(1);
}
process.exit(0);
