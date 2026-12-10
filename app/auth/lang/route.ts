import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { logDebug } from "@/lib/debug";
import { saveUserLang } from "@/lib/auth-store";
import { setLangPreferenceCookie } from "@/lib/preference-cookies";
import { requireSteamSession } from "@/lib/session";
import type { Lang } from "@/lib/types";
import { getExternalOrigin } from "@/lib/requestOrigin";

export async function POST(req: NextRequest) {
  const form = await req.formData();
  const lang: Lang = String(form.get("lang") ?? "ru") === "en" ? "en" : "ru";
  await setLangPreferenceCookie(lang);

  const session = await requireSteamSession();
  logDebug("auth.lang.saved", { lang, cookieSaved: true, sessionPresent: Boolean(session) });
  if (session) {
    await saveUserLang(session.steamId, lang);
  }
  const referer = req.headers.get("referer");
  if (referer) {
    try {
      const target = new URL(referer);
      if (target.pathname === "/settings") {
        return NextResponse.redirect(`${target.origin}/settings?saved=lang`);
      }
    } catch {
      // Fall back to the original referer behavior for malformed values.
    }
    return NextResponse.redirect(referer);
  }

  return NextResponse.redirect(`${getExternalOrigin(req)}/`);
}
