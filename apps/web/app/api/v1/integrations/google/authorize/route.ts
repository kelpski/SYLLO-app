import { ApiError } from "@syllo/api";
import { createOAuthState, createPkcePair, GoogleCalendarProvider, loadEncryptionKeys, loadGoogleCalendarConfig } from "@syllo/integrations";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createHandler } from "@/lib/api/server";
import { getSiteUrl } from "@/lib/env";
import { OAUTH_COOKIE, oauthCookieOptions, sealOAuthCookie } from "../oauth-cookie";

export const dynamic = "force-dynamic";

/** Starts Google Calendar OAuth (PKCE + signed state cookie). `requires_configuration` without credentials. */
export const GET = createHandler({
  name: "integrations.google.authorize",
  auth: "user",
  schema: z.object({ returnTo: z.string().regex(/^\/[a-z0-9/_-]*$/i).max(100).default("/integrations"), format: z.enum(["redirect", "json"]).default("redirect") }),
  rateLimit: { limit: 10, windowMs: 60_000 },
  handler: async ({ input, user }) => {
    const provider = new GoogleCalendarProvider(loadGoogleCalendarConfig(process.env));
    const availability = provider.availability();
    if (availability.availability !== "available") throw new ApiError("requires_configuration", "Google Calendar is not configured on this server.", { details: { messageKey: availability.reason?.key } });
    if (!(await loadEncryptionKeys(process.env))) throw new ApiError("requires_configuration", "INTEGRATION_TOKEN_ENCRYPTION_KEY is required to store calendar tokens.", { details: { messageKey: "integrations.errors.encryptionKeyMissing" } });
    const pkce = await createPkcePair();
    const state = createOAuthState();
    const url = provider.authorizeUrl({ redirectUri: `${getSiteUrl()}/api/v1/integrations/google/callback`, state, codeChallenge: pkce.codeChallenge });
    const cookie = await sealOAuthCookie({ state, verifier: pkce.codeVerifier, userId: user.id, returnTo: input.returnTo });
    const res = input.format === "json" ? NextResponse.json({ data: { url } }) : NextResponse.redirect(url, 303);
    res.cookies.set(OAUTH_COOKIE, cookie, oauthCookieOptions);
    return res;
  },
});
