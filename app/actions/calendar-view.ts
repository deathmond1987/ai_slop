"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { logDebug } from "@/lib/debug";
import { saveUserCalendarView } from "@/lib/auth-store";
import {
  calendarSideQueryValue,
  monthFromFormData,
  parseCalendarSide,
  parseView,
  VIEW_COOKIE,
  type CalendarView,
} from "@/lib/display-mode";
import { shouldUseSecureSessionCookie } from "@/lib/requestOrigin";
import { requireSteamSession } from "@/lib/session";

export async function setCalendarView(formData: FormData) {
  const view: CalendarView = parseView(String(formData.get("view") ?? "")) ?? "grid";
  const side = parseCalendarSide(String(formData.get("side") ?? ""));
  const month = monthFromFormData(formData);

  const cookieStore = await cookies();
  cookieStore.set(VIEW_COOKIE, view, {
    maxAge: 60 * 60 * 24 * 365,
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: shouldUseSecureSessionCookie(await headers()),
  });

  const session = await requireSteamSession();
  logDebug("calendarView.save", {
    view,
    cookieSaved: true,
    monthOk: month !== undefined,
    sessionPresent: Boolean(session),
  });
  if (session) {
    await saveUserCalendarView(session.steamId, view);
  }

  const params = new URLSearchParams({ view, side: calendarSideQueryValue(side) });
  if (month) params.set("month", month);
  redirect(`/calendar?${params.toString()}`);
}
