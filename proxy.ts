import { NextResponse, type NextRequest } from "next/server";
import { shouldUseSecureSessionCookie } from "./lib/requestOrigin";

// Keep in sync with SESSION_COOKIE in lib/session.ts (asserted by
// tests/session-never-expires.test.ts).
const SESSION_COOKIE = "steam_calendar_session";
// Browsers cap persistent cookies near 400 days; re-setting the cookie on
// every request makes the expiry slide with activity, so an actively used
// session never lapses.
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 400;

export function proxy(request: NextRequest): NextResponse {
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (!token) return NextResponse.next();

  const response = NextResponse.next();
  response.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: shouldUseSecureSessionCookie(request.headers),
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|txt|xml|webmanifest)$).*)",
  ],
};