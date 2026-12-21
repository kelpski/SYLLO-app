import type { EmailOtpType } from "@supabase/supabase-js";
import { safeNextPath } from "@syllo/auth";
import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const TYPES: readonly EmailOtpType[] = ["signup", "invite", "magiclink", "recovery", "email_change", "email"];

/**
 * Token-hash email links (`{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=…`).
 * Works across devices, unlike PKCE codes which need the verifier cookie of the original browser.
 */
export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type") as EmailOtpType | null;
  const fallback = type === "recovery" ? "/reset-password" : "/overview";
  const next = safeNextPath(url.searchParams.get("next"), fallback);

  if (!tokenHash || !type || !TYPES.includes(type)) {
    return NextResponse.redirect(new URL("/sign-in?error=callback_failed", request.url));
  }
  const supabase = await getSupabaseServerClient();
  if (!supabase) return NextResponse.redirect(new URL("/sign-in?error=callback_failed", request.url));

  const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
  if (error) return NextResponse.redirect(new URL("/sign-in?error=link_expired", request.url));

  const res = NextResponse.redirect(new URL(next, request.url));
  res.headers.set("cache-control", "private, no-store");
  return res;
}
