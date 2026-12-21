import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { ONBOARDED_COOKIE } from "@/lib/supabase/proxy";

export const dynamic = "force-dynamic";

/** Signs out this browser (POST only; cross-site posts are rejected). */
export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (origin) {
    let host: string | null = null;
    try {
      host = new URL(origin).host;
    } catch {
      host = null;
    }
    if (host !== request.nextUrl.host) return new NextResponse(null, { status: 403 });
  }
  const supabase = await getSupabaseServerClient();
  if (supabase) await supabase.auth.signOut({ scope: "local" });
  const res = NextResponse.redirect(new URL("/sign-in?notice=signed_out", request.url), { status: 303 });
  res.cookies.delete(ONBOARDED_COOKIE);
  res.headers.set("cache-control", "private, no-store");
  return res;
}
