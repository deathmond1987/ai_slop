import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { logDebug } from "@/lib/debug";
import { saveUserCalendarBgBlur } from "@/lib/auth-store";
import { normalizeCalendarBgBlurPct } from "@/lib/calendar-bg-blur";
import { requireSteamSession } from "@/lib/session";
import { getExternalOrigin } from "@/lib/requestOrigin";

export async function POST(req: NextRequest) {
  const form = await req.formData();
  const pct = normalizeCalendarBgBlurPct(form.get("blur"));
  const session = await requireSteamSession();
  logDebug("auth.calendarBgBlur.saved", {
    pct,
    sessionPresent: Boolean(session),
  });
  if (session && pct !== undefined) {
    await saveUserCalendarBgBlur(session.steamId, pct);
  }
  const referer = req.headers.get("referer");
  if (referer) {
    try {
      const target = new URL(referer);
      if (target.pathname === "/settings") {
        return NextResponse.redirect(`${target.origin}/settings?saved=calendar-bg-blur`);
      }
    } catch {
      // Fall back to the original referer behavior for malformed values.
    }
    return NextResponse.redirect(referer);
  }

  return NextResponse.redirect(`${getExternalOrigin(req)}/`);
}