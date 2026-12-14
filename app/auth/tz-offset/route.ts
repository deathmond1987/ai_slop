import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { logDebug } from "@/lib/debug";
import { saveUserTzOffset } from "@/lib/auth-store";
import { normalizeTzOffsetFormValue } from "@/lib/tz-offset";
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
  const minutes = normalizeTzOffsetFormValue(form.get("tzOffset"));
  const session = await requireSteamSession();
  logDebug("auth.tzOffset.saved", {
    minutes,
    sessionPresent: Boolean(session),
  });
  let saved = false;
  if (session && minutes !== undefined) {
    saved = await saveUserTzOffset(session.steamId, minutes);
  }
  const origin = getExternalOrigin(req);
  const back = safeBackUrl(req.headers.get("referer"), origin, "/auth/tz-offset");
  if (back) {
    const target = new URL(back);
    if (target.pathname === "/settings") {
      target.search = `?saved=${saved ? "tz-offset" : "tz-offset-failed"}`;
    }
    return NextResponse.redirect(target.toString());
  }

  return NextResponse.redirect(`${origin}/`);
}