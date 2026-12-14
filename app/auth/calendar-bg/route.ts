import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { logDebug } from "@/lib/debug";
import { saveUserCalendarBgBlur, saveUserExperimentalCalendarBg } from "@/lib/auth-store";
import { normalizeCalendarBgBlurPct } from "@/lib/calendar-bg-blur";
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
  const enabled = form.get("enabled") === "1";
  const blurPct = normalizeCalendarBgBlurPct(form.get("blur"));
  const session = await requireSteamSession();
  logDebug("auth.calendarBg.saved", {
    enabled,
    blurPct,
    sessionPresent: Boolean(session),
  });
  if (session) {
    await saveUserExperimentalCalendarBg(session.steamId, enabled);
    if (blurPct !== undefined) {
      await saveUserCalendarBgBlur(session.steamId, blurPct);
    }
  }
  const origin = getExternalOrigin(req);
  const back = safeBackUrl(req.headers.get("referer"), origin, "/auth/calendar-bg");
  if (back) {
    const target = new URL(back);
    if (target.pathname === "/settings") target.search = "?saved=calendar-bg";
    return NextResponse.redirect(target.toString());
  }

  return NextResponse.redirect(`${origin}/`);
}