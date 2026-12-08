import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { logDebug } from "@/lib/debug";
import { saveUserExperimentalCalendarBg } from "@/lib/auth-store";
import { requireSteamSession } from "@/lib/session";
import { getExternalOrigin } from "@/lib/requestOrigin";

export async function POST(req: NextRequest) {
  const form = await req.formData();
  const enabled = form.get("enabled") === "1";
  const session = await requireSteamSession();
  logDebug("auth.calendarBg.saved", {
    enabled,
    sessionPresent: Boolean(session),
  });
  if (session) {
    await saveUserExperimentalCalendarBg(session.steamId, enabled);
  }
  const referer = req.headers.get("referer");
  if (referer) {
    try {
      const target = new URL(referer);
      if (target.pathname === "/settings") {
        return NextResponse.redirect(`${target.origin}/settings?saved=calendar-bg`);
      }
    } catch {
      // Fall back to the original referer behavior for malformed values.
    }
    return NextResponse.redirect(referer);
  }

  return NextResponse.redirect(`${getExternalOrigin(req)}/`);
}