import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import {
  getSteamIdFromCalendarFeedToken,
  getSteamSessionData,
  getUserPreferences,
  identifiedSessionFromProfile,
} from "@/lib/auth-store";
import { loadCalendarFeedDataUncached } from "@/lib/calendar-feed-data";
import { logDebug, sanitizeDebugError } from "@/lib/debug";
import { buildIcsCalendar } from "@/lib/ical";
import { resolveTzSpec } from "@/lib/release-time-core";
import { requireSteamSession } from "@/lib/session";
import type { IdentifiedSession } from "@/lib/types";

export const dynamic = "force-dynamic";

async function sessionFromFeedToken(token: string): Promise<IdentifiedSession | null> {
  const steamId = await getSteamIdFromCalendarFeedToken(token);
  if (!steamId) {
    logDebug("ics.feed_token.invalid");
    return null;
  }

  const data = await getSteamSessionData(steamId);
  if (!data?.steamId) {
    logDebug("ics.feed_token.session_missing");
    return null;
  }

  return identifiedSessionFromProfile(data);
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  const feedToken = req.nextUrl.searchParams.get("token");
  const openInline = req.nextUrl.searchParams.get("open") === "1";
  let session: IdentifiedSession | null = null;

  if (feedToken) {
    logDebug("ics.request.with_token", { tokenPresent: true });
    session = await sessionFromFeedToken(feedToken);
    if (!session) {
      return new NextResponse("Invalid calendar feed token", { status: 401 });
    }
  } else {
    logDebug("ics.request.with_session");
    session = await requireSteamSession();
    if (!session) {
      return NextResponse.redirect(new URL("/auth/login", req.url));
    }
  }

  try {
    // The feed token carries no browser cookie: resolve wall-clock custom
    // times with the saved release time zone (PT fallback).
    const prefs = await getUserPreferences(session.steamId);
    const tz = resolveTzSpec({ tzOffsetMinutes: prefs?.tzOffsetMinutes, cookieZone: null });
    const { result } = await loadCalendarFeedDataUncached(session, tz);
    const body = buildIcsCalendar(result.games, new Date(), tz);
    logDebug("ics.built", {
      gameCount: result.games.length,
      bodyLength: body.length,
    });

    return new NextResponse(body, {
      headers: {
        "cache-control": "no-store",
        "content-disposition": openInline
          ? "inline; filename=steam-calendar.ics"
          : "attachment; filename=steam-calendar.ics",
        "content-type": "text/calendar; charset=utf-8",
        "x-robots-tag": "noindex, nofollow",
      },
    });
  } catch (error) {
    logDebug("ics.build_failed", {
      error: sanitizeDebugError(error),
    });
    return new NextResponse("Failed to build calendar export", { status: 500 });
  }
}
