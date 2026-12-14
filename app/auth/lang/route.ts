import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { logDebug } from "@/lib/debug";
import { saveUserLang } from "@/lib/auth-store";
import { setLangPreferenceCookie } from "@/lib/preference-cookies";
import { requireSteamSession } from "@/lib/session";
import type { Lang } from "@/lib/types";
import { getExternalOrigin } from "@/lib/requestOrigin";
import { safeBackUrl } from "@/lib/safe-back-url";

export async function POST(req: NextRequest) {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "invalid_form" }, { status: 400 });
  }
  const lang: Lang = String(form.get("lang") ?? "ru") === "en" ? "en" : "ru";
  await setLangPreferenceCookie(lang);

  const session = await requireSteamSession();
  logDebug("auth.lang.saved", { lang, cookieSaved: true, sessionPresent: Boolean(session) });
  if (session) {
    await saveUserLang(session.steamId, lang);
  }
  const origin = getExternalOrigin(req);
  const back = safeBackUrl(req.headers.get("referer"), origin, "/auth/lang");
  if (back) {
    const target = new URL(back);
    if (target.pathname === "/settings") target.search = "?saved=lang";
    return NextResponse.redirect(target.toString());
  }

  return NextResponse.redirect(`${origin}/`);
}
