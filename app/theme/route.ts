import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { logDebug } from "@/lib/debug";
import { setThemePreferenceCookie } from "@/lib/preference-cookies";
import { getExternalOrigin } from "@/lib/requestOrigin";
import { safeBackUrl } from "@/lib/safe-back-url";

function withSettingsSavedTarget(target: string): string {
  try {
    const url = new URL(target);
    if (url.pathname !== "/settings") return target;

    url.searchParams.set("saved", "theme");
    return url.toString();
  } catch {
    return target;
  }
}

export async function POST(req: NextRequest) {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "invalid_form" }, { status: 400 });
  }
  const preference = await setThemePreferenceCookie(String(form.get("theme") ?? ""));

  logDebug("theme.saved", {
    preference,
    cookiePresent: preference !== "system",
  });

  const target =
    safeBackUrl(req.headers.get("referer"), getExternalOrigin(req), "/theme") ??
    `${getExternalOrigin(req)}/`;
  return NextResponse.redirect(withSettingsSavedTarget(target), 303);
}
