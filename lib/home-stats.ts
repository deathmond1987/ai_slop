import "server-only";
import { collectUpcoming } from "./upcoming";
import { todayISO } from "./calendar";
import type { TzSpec } from "./release-time-core";
import { releaseCountdownDays } from "./release-countdown-core";
import type { IdentifiedSession } from "./types";

export interface HomeNextRelease {
  name: string;
  date: string;
}

export interface HomeStats {
  releasesThisMonth: number;
  nextRelease: HomeNextRelease | null;
  daysUntilNextRelease: number | null;
  wishlistUnreleased: number;
}

export async function getHomeStats(
  session: IdentifiedSession,
  tz?: TzSpec | null
): Promise<HomeStats> {
  const today = todayISO(tz);
  const monthPrefix = today.slice(0, 7);
  const { games } = await collectUpcoming(session, { tz });

  let releasesThisMonth = 0;
  let wishlistUnreleased = 0;
  let nextRelease: HomeNextRelease | null = null;
  let nextDate: string | null = null;

  for (const game of games) {
    if (game.sources.includes("wishlist")) wishlistUnreleased += 1;

    const date = game.releaseDate;
    if (!date) continue;

    if (date >= today && date.startsWith(monthPrefix)) releasesThisMonth += 1;

    if (date >= today && (nextDate === null || date < nextDate)) {
      nextDate = date;
      nextRelease = { name: game.name, date };
    }
  }

  return {
    releasesThisMonth,
    nextRelease,
    daysUntilNextRelease: nextDate ? releaseCountdownDays(nextDate, today) : null,
    wishlistUnreleased,
  };
}