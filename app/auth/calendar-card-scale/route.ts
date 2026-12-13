import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { logDebug } from "@/lib/debug";
import { saveUserCalendarCardScale } from "@/lib/auth-store";
import { normalizeCalendarCardScalePct } from "@/lib/calendar-card-scale";
import { requireSteamSession } from "@/lib/session";
import { getExternalOrigin } from "@/lib/requestOrigin";
import { safeBackUrl } from "@/lib/safe-back-url";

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
  const origin = getExternalOrigin(req);
  const back = safeBackUrl(req.headers.get("referer"), origin, "/auth/calendar-card-scale");
  if (back) {
    const target = new URL(back);
    if (target.pathname === "/settings") target.search = "?saved=card-scale";
    return NextResponse.redirect(target.toString());
  }

  return NextResponse.redirect(`${origin}/`);
}