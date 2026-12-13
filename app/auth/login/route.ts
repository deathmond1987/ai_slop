import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { buildSteamOpenIdLoginUrl, LOGIN_STATE_COOKIE } from "@/lib/auth";
import { logDebug } from "@/lib/debug";
import { getExternalOrigin, shouldUseSecureSessionCookie } from "@/lib/requestOrigin";

const LOGIN_STATE_MAX_AGE_SECONDS = 600;

export async function GET(req: NextRequest) {
  const origin = getExternalOrigin(req);
  const loginState = randomBytes(16).toString("hex");
  const redirectUrl = buildSteamOpenIdLoginUrl(origin, loginState);
  const url = new URL(redirectUrl);
  const returnTo = url.searchParams.get("openid.return_to") ?? "";
  const returnToUrl = new URL(returnTo);

  logDebug("auth.login.redirect", {
    hasReturnTo: Boolean(returnTo),
    returnToHost: returnToUrl.host,
    returnToProtocol: returnToUrl.protocol.replace(":", ""),
  });

  const response = NextResponse.redirect(redirectUrl, {
    headers: { "Cache-Control": "no-store" },
  });
  response.cookies.set(LOGIN_STATE_COOKIE, loginState, {
    httpOnly: true,
    sameSite: "lax",
    secure: shouldUseSecureSessionCookie(req.headers),
    maxAge: LOGIN_STATE_MAX_AGE_SECONDS,
    path: "/",
  });
  return response;
}
