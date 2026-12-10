import { Suspense } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { CalendarFeed } from "@/components/CalendarFeed";
import { CalendarFeedSkeleton } from "@/components/CalendarFeedSkeleton";
import { CalendarSubscriptionMenu } from "@/components/CalendarSubscriptionMenu";
import { CalendarViewToggle } from "@/components/CalendarViewToggle";
import { HistoryView } from "@/components/HistoryView";
import { getCalendarFeedToken, getUserPreferences } from "@/lib/auth-store";
import {
  calendarFeedPath,
  calendarFeedUrl,
  googleCalendarImportUrl,
} from "@/lib/calendar-feed-link";
import { getBridgeEvents, getBridgeStatus } from "@/lib/bridge-store";
import { checkBridgeHealth, fetchBridgeFeedStats } from "@/lib/calendar-bridge";
import { getCalendarView, parseCalendarSide, parseMonth, parseView } from "@/lib/display-mode";
import { logDebug } from "@/lib/debug";
import { getLang, getT } from "@/lib/i18n";
import { getExternalOriginFromHeaders } from "@/lib/requestOrigin";
import { requireSteamSession } from "@/lib/session";
import type { IdentifiedSession } from "@/lib/types";
import { loadCalendarFeedData } from "@/lib/calendar-feed-data";

export const dynamic = "force-dynamic";

/** Streamed counter for the "by dates" tab; reuses the cached calendar collection. */
async function CalendarUpcomingCount({ session }: { session: IdentifiedSession }) {
  const { result } = await loadCalendarFeedData(session);
  const count = result.games.filter(
    (game) => game.releaseDate || typeof game.releaseYear === "number"
  ).length;
  return <span className="calendar-view-count">{count}</span>;
}

export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requireSteamSession();
  if (!session) {
    logDebug("calendar.page.session_missing");
    redirect("/auth/login");
  }

  const sp = await searchParams;
  const { year, month1 } = parseMonth(sp.month);
  const [lang, t, cookieView, prefs] = await Promise.all([
    getLang(session.steamId),
    getT(session.steamId),
    getCalendarView(session.steamId),
    getUserPreferences(session.steamId),
  ]);
  const view = parseView(sp.view) ?? cookieView;
  const side = parseCalendarSide(sp.side);
  const requestHeaders = await headers();
  const origin = getExternalOriginFromHeaders(requestHeaders);
  const [feedToken, bridgeStatus, bridgeEvents] = await Promise.all([
    getCalendarFeedToken(session.steamId),
    getBridgeStatus(session.steamId),
    getBridgeEvents(session.steamId, 25),
  ]);
  const [bridgeHealth, bridgeFeedStats] = await Promise.all([
    checkBridgeHealth(
      bridgeStatus.configured ? bridgeStatus.bridgeUrl : undefined,
      session.proxyUrl
    ),
    fetchBridgeFeedStats(session.steamId),
  ]);
  const feedPath = feedToken ? calendarFeedPath(feedToken) : undefined;
  const localFeedUrl = feedToken && origin ? calendarFeedUrl(origin, feedToken) : undefined;
  const bridgeFeedUrl =
    bridgeStatus.configured && bridgeStatus.bridgeUrl && feedToken
      ? `${bridgeStatus.bridgeUrl.replace(/\/+$/, "")}/f/${feedToken}`
      : undefined;
  const publicFeedUrl = bridgeFeedUrl ?? localFeedUrl;
  const googleUrl =
    bridgeFeedUrl && bridgeStatus.lastPushAt
      ? googleCalendarImportUrl(bridgeFeedUrl)
      : undefined;
  const feedStatus = Array.isArray(sp.feed) ? sp.feed[0] : sp.feed;
  const bridgeFlash = Array.isArray(sp.bridge) ? sp.bridge[0] : sp.bridge;
  const openGoogleParam = Array.isArray(sp.openGoogle) ? sp.openGoogle[0] : sp.openGoogle;
  const openGoogle = openGoogleParam === "1";
  const monthValue = `${year}-${String(month1).padStart(2, "0")}`;
  logDebug("calendar.page.render", {
    view,
    year,
    month1,
    hasFeedToken: Boolean(feedToken),
    hasOrigin: Boolean(origin),
    bridgeConfigured: bridgeStatus.configured,
    bridgeFeedUsed: Boolean(bridgeFeedUrl),
    googleLinkShown: Boolean(googleUrl),
  });

  return (
    <section className="flex flex-col gap-2">
      <div className="relative z-10 flex items-center justify-between flex-wrap gap-2 text-xs">
        <div className="flex items-center gap-1 flex-wrap">
          <h1 className="sr-only">{t("calendar.title")}</h1>
          <CalendarViewToggle
            lang={lang}
            view={view}
            side={side}
            year={year}
            month1={month1}
            countSlot={
              <Suspense fallback={null}>
                <CalendarUpcomingCount session={session} />
              </Suspense>
            }
          />
        </div>
        <CalendarSubscriptionMenu
          steamId={session.steamId}
          feedPath={feedPath}
          feedUrl={publicFeedUrl}
          googleUrl={googleUrl}
          monthValue={monthValue}
          view={view}
          feedStatus={feedStatus}
          bridge={bridgeStatus}
          bridgeFlash={bridgeFlash}
          bridgeEvents={bridgeEvents}
          bridgeHealth={bridgeHealth}
          bridgeFeedStats={bridgeFeedStats}
          openGoogle={openGoogle}
        />
      </div>

      {view === "history" ? (
        <HistoryView lang={lang} />
      ) : (
        <Suspense fallback={<CalendarFeedSkeleton view={view} />}>
          <CalendarFeed session={session} lang={lang} view={view} side={side} year={year} month1={month1} bgExperimental={prefs?.experimentalCalendarBg === true} />
        </Suspense>
      )}
    </section>
  );
}
