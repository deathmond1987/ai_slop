import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { logDebug } from "@/lib/debug";
import { saveUserCalendarCardScale } from "@/lib/auth-store";
import { normalizeCalendarCardScalePct } from "@/lib/calendar-card-scale";
import { requireSteamSession } from "@/lib/session";
import { getExternalOrigin } from "@/lib/requestOrigin";

export async function POST(req: NextRequest) {
  const form = await req.formData();
  const pct = normalizeCalendarCardScalePct(form.get("scale"));
  const session = await requireSteamSession();
  logDebug("auth.calendarCardScale.saved", {
    pct,
    sessionPresent: Boolean(session),
  });
  if (session && pct !== undefined) {
    await saveUserCalendarCardScale(session.steamId, pct);
  }
  const referer = req.headers.get("referer");
  if (referer) {
    try {
      const target = new URL(referer);
      if (target.pathname === "/settings") {
        return NextResponse.redirect(`${target.origin}/settings?saved=card-scale`);
      }
    } catch {
      // Fall back to the original referer behavior for malformed values.
    }
    return NextResponse.redirect(referer);
  }

  return NextResponse.redirect(`${getExternalOrigin(req)}/`);
}