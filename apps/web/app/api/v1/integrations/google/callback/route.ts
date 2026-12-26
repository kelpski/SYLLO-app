import { connectGoogle } from "@syllo/api/server";
import { GoogleCalendarProvider, loadEncryptionKeys, loadGoogleCalendarConfig } from "@syllo/integrations";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createHandler, logger } from "@/lib/api/server";
import { getSiteUrl } from "@/lib/env";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { OAUTH_COOKIE, oauthCookieOptions, openOAuthCookie } from "../oauth-cookie";
import { errorMessage } from "@syllo/utils";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Google redirects here. Verifies the signed state cookie (same user, same state), exchanges the
 * code with the PKCE verifier, stores the tokens encrypted and runs the first sync, then sends the
 * student back with `?google=connected|error`.
 */
export const GET = createHandler({
  name: "integrations.google.callback",
  auth: "user",
  schema: z.object({ code: z.string().max(2000).optional(), state: z.string().max(200).optional(), error: z.string().max(200).optional() }),
  rateLimit: { limit: 10, windowMs: 60_000 },
  handler: async ({ input, user }) => {
    const jar = await cookies();
    const sealed = await openOAuthCookie(jar.get(OAUTH_COOKIE)?.value);
    const back = (status: string, returnTo = "/integrations") => {
      const res = NextResponse.redirect(`${getSiteUrl()}${returnTo}?google=${status}`, 303);
      res.cookies.set(OAUTH_COOKIE, "", { ...oauthCookieOptions, maxAge: 0 });
      return res;
    };
    if (input.error) return back("denied", sealed?.returnTo);
    if (!sealed || !input.code || !input.state || sealed.state !== input.state || sealed.userId !== user.id) return back("invalid_state");
    const keys = await loadEncryptionKeys(process.env);
    const admin = getSupabaseAdminClient();
    if (!keys || !admin) return back("not_configured", sealed.returnTo);
    const provider = new GoogleCalendarProvider(loadGoogleCalendarConfig(process.env));
    try {
      const tokens = await provider.exchangeCode({ code: input.code, redirectUri: `${getSiteUrl()}/api/v1/integrations/google/callback`, codeVerifier: sealed.verifier });
      await connectGoogle(admin, keys, user.id, tokens, provider, new Date());
      return back("connected", sealed.returnTo);
    } catch (error) {
      logger.warn("integrations.google.callback_failed", { error: errorMessage(error) });
      return back("error", sealed.returnTo);
    }
  },
});
