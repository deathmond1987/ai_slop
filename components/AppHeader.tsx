import "server-only";
import { getUserPreferences } from "@/lib/auth-store";
import {
  calendarCardScaleFactor,
  resolveCalendarCardScalePct,
} from "@/lib/calendar-card-scale";
import { getLang } from "@/lib/i18n";
import { runWithProxyContext } from "@/lib/proxy";
import { getSteamSession } from "@/lib/session";
import type { ThemePreference } from "@/lib/theme-mode";
import { getWishlistTotalForSession } from "@/lib/wishlist-total-cache";
import { Header } from "@/components/Header";

export async function AppHeader({ theme }: { theme: ThemePreference }) {
  const session = await getSteamSession();
  const lang = await getLang(session?.steamId);
  const signedIn = Boolean(session?.steamId);
  const prefs = session?.steamId
    ? await getUserPreferences(session.steamId)
    : undefined;
  const wishlistTotal = signedIn
    ? await runWithProxyContext(session?.proxyUrl, () =>
        getWishlistTotalForSession(session, { refresh: false })
      )
    : undefined;
  const cardScale = calendarCardScaleFactor(
    resolveCalendarCardScalePct(prefs?.calendarCardScalePct)
  );

  return (
    <>
      <style>{`:root{--calendar-card-scale:${cardScale}}`}</style>
      <Header
        lang={lang}
        theme={theme}
        signedIn={signedIn}
        displayName={session?.displayName}
        avatar={session?.avatar}
        storeCc={session?.storeCc}
        initialTotal={wishlistTotal}
      />
    </>
  );
}