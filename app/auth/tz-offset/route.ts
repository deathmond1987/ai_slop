import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { logDebug } from "@/lib/debug";
import { saveUserTzOffset } from "@/lib/auth-store";
import { normalizeTzOffsetFormValue } from "@/lib/tz-offset";
import { requireSteamSession } from "@/lib/session";
import { getExternalOrigin } from "@/lib/requestOrigin";

export async function POST(req: NextRequest) {
  const form = await req.formData();
  const minutes = normalizeTzOffsetFormValue(form.get("tzOffset"));
  const session = await requireSteamSession();
  logDebug("auth.tzOffset.saved", {
    minutes,
    sessionPresent: Boolean(session),
  });
  if (session && minutes !== undefined) {
    await saveUserTzOffset(session.steamId, minutes);
  }
  const referer = req.headers.get("referer");
  if (referer) {
    try {
      const target = new URL(referer);
      if (target.pathname === "/settings") {
        return NextResponse.redirect(`${target.origin}/settings?saved=tz-offset`);
      }
    } catch {
      // Fall back to the original referer behavior for malformed values.
    }
    return NextResponse.redirect(referer);
  }

  return NextResponse.redirect(`${getExternalOrigin(req)}/`);
}