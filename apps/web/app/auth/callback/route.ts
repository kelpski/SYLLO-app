import { isProviderDisabledError, safeNextPath } from "@syllo/auth";
import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/**
 * OAuth + email-link (PKCE) callback: exchanges `?code=` for a session cookie, then redirects
 * to the sanitised `?next=` path. Provider errors come back as `?error=…&error_description=…`.
 */
export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const next = safeNextPath(url.searchParams.get("next"));
  const fail = (reason: string) => NextResponse.redirect(new URL(`/sign-in?error=${reason}`, request.url));

  const providerError = url.searchParams.get("error");
  if (providerError) {
    const description = url.searchParams.get("error_description");
    if (isProviderDisabledError({ code: url.searchParams.get("error_code"), message: description })) {
      return fail("provider_not_configured");
    }
    return fail(url.searchParams.get("error_code") === "otp_expired" ? "link_expired" : "callback_failed");
  }

  const code = url.searchParams.get("code");
  if (!code) return fail("callback_failed");

  const supabase = await getSupabaseServerClient();
  if (!supabase) return fail("callback_failed");

  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) return fail(error.code === "flow_state_expired" || error.code === "otp_expired" ? "link_expired" : "callback_failed");

  const res = NextResponse.redirect(new URL(next, request.url));
  res.headers.set("cache-control", "private, no-store");
  return res;
}
