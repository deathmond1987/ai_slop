import "server-only";
import { getUserPreferences } from "@/lib/auth-store";
import {
  calendarBgBlurScaleFactor,
  resolveCalendarBgBlurPct,
} from "@/lib/calendar-bg-blur";
import {
  calendarCardScaleFactor,
  resolveCalendarCardScalePct,
} from "@/lib/calendar-card-scale";
import { loadCalendarFeedData } from "@/lib/calendar-feed-data";
import { getLang } from "@/lib/i18n";
import { runWithProxyContext } from "@/lib/proxy";
import { nextReleaseCandidates } from "@/lib/release-time-core";
import { resolveRequestTz } from "@/lib/request-tz";
import { getSteamSession } from "@/lib/session";
import type { ThemePreference } from "@/lib/theme-mode";
import type { IdentifiedSession } from "@/lib/types";
import { getWishlistTotalForSession } from "@/lib/wishlist-total-cache";
import { Header } from "@/components/Header";

export async function AppHeader({ theme }: { theme: ThemePreference }) {
  const session = await getSteamSession();
  const lang = await getLang(session?.steamId);
  const signedIn = Boolean(session?.steamId);
  const prefs = session?.steamId
    ? await getUserPreferences(session.steamId)
    : undefined;
  const tz = await resolveRequestTz(prefs?.tzOffsetMinutes);
  const wishlistTotal = signedIn
    ? await runWithProxyContext(session?.proxyUrl, () =>
        getWishlistTotalForSession(session, { refresh: false, tz })
      )
    : undefined;
  // Header countdown source: nearest exact-date releases from the calendar feed.
  // Best-effort — a feed failure must not break the header.
  let releaseCandidates: ReturnType<typeof nextReleaseCandidates> = [];
  const steamId = session?.steamId;
  if (steamId) {
    const identifiedSession: IdentifiedSession = { ...session, steamId };
    try {
      const { result } = await loadCalendarFeedData(identifiedSession, tz);
      releaseCandidates = nextReleaseCandidates(result.games, tz);
    } catch {
      releaseCandidates = [];
    }
  }
  const cardScale = calendarCardScaleFactor(
    resolveCalendarCardScalePct(prefs?.calendarCardScalePct)
  );
  const bgBlurScale = calendarBgBlurScaleFactor(
    resolveCalendarBgBlurPct(prefs?.calendarBgBlurPct)
  );

  return (
    <>
      <style>{`:root{--calendar-card-scale:${cardScale};--calendar-bg-blur-scale:${bgBlurScale}}`}</style>
      <Header
        lang={lang}
        theme={theme}
        signedIn={signedIn}
        displayName={session?.displayName}
        avatar={session?.avatar}
        storeCc={session?.storeCc}
        initialTotal={wishlistTotal}
        releaseCandidates={releaseCandidates}
        tz={tz}
      />
    </>
  );
}