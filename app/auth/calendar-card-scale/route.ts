import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { logDebug } from "@/lib/debug";
import { saveUserCalendarCardScale } from "@/lib/auth-store";
import { normalizeCalendarCardScalePct } from "@/lib/calendar-card-scale";
import { requireSteamSession } from "@/lib/session";
import { getExternalOrigin } from "@/lib/requestOrigin";
import { safeBackUrl } from "@/lib/safe-back-url";

export async function POST(req: NextRequest) {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "invalid_form" }, { status: 400 });
  }
  const pct = normalizeCalendarCardScalePct(form.get("scale"));
  const session = await requireSteamSession();
  logDebug("auth.calendarCardScale.saved", {
    pct,
    sessionPresent: Boolean(session),
  });
  let saved = false;
  if (session && pct !== undefined) {
    saved = await saveUserCalendarCardScale(session.steamId, pct);
  }
  const origin = getExternalOrigin(req);
  const back = safeBackUrl(req.headers.get("referer"), origin, "/auth/calendar-card-scale");
  if (back) {
    const target = new URL(back);
    if (target.pathname === "/settings") {
      target.search = `?saved=${saved ? "card-scale" : "card-scale-failed"}`;
    }
    return NextResponse.redirect(target.toString());
  }

  return NextResponse.redirect(`${origin}/`);
}