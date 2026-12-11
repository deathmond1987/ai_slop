import "server-only";
import { cache } from "react";
import { earlyAccessStoreCc } from "./early-access-core.ts";
import { enrichManualOnlyGames } from "./manual-game-details";
import { reconcileManualReleaseDates } from "./manual-release-dates";
import { mergeManualReleaseDates } from "./manual-release-dates-core.ts";
import { runWithProxyContext } from "./proxy";
import { collectUpcoming } from "./upcoming";
import type { IdentifiedSession } from "./types";

async function collectCalendarFeed(session: IdentifiedSession) {
  const collected = await collectUpcoming(session);
  const manualEntries = await reconcileManualReleaseDates(
    session.steamId,
    earlyAccessStoreCc(session.storeCc)
  );
  const merged = mergeManualReleaseDates(collected.games, manualEntries);
  const games = await enrichManualOnlyGames(session, collected.games, merged);
  return {
    manualEntries,
    result: { ...collected, games },
  };
}

// Shared by the calendar page and CalendarFeed within one render pass; React
// cache() keeps the collection and manual-date reconciliation from running twice.
export const loadCalendarFeedData = cache(async (session: IdentifiedSession) =>
  runWithProxyContext(session.proxyUrl, () => collectCalendarFeed(session))
);

/**
 * Same games-with-manual-dates set without the render cache: the ICS feed
 * route and the bridge push serve Google Calendar, which polls the feed and
 * must see fresh manual release dates on every fetch.
 */
export async function loadCalendarFeedDataUncached(session: IdentifiedSession) {
  return runWithProxyContext(session.proxyUrl, () => collectCalendarFeed(session));
}