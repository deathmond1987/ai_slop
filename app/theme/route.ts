import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { logDebug } from "@/lib/debug";
import { setThemePreferenceCookie } from "@/lib/preference-cookies";
import { getExternalOrigin } from "@/lib/requestOrigin";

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

function safeBackUrl(req: NextRequest, referer: string | null): string | null {
  if (!referer) return null;

  try {
    const target = new URL(referer);
    const expected = new URL(getExternalOrigin(req));
    if (target.origin !== expected.origin) return null;
    if (target.pathname === "/theme") return null;

    target.hash = "";
    return `${expected.origin}${target.pathname}${target.search}`;
  } catch {
    return null;
  }
}

export async function POST(req: NextRequest) {
  const form = await req.formData();
  const preference = await setThemePreferenceCookie(String(form.get("theme") ?? ""));

  logDebug("theme.saved", {
    preference,
    cookiePresent: preference !== "system",
  });

  const target =
    safeBackUrl(req, req.headers.get("referer")) ?? `${getExternalOrigin(req)}/`;
  return NextResponse.redirect(withSettingsSavedTarget(target), 303);
}
