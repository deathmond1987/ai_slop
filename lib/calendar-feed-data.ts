import "server-only";
import { cache } from "react";
import { earlyAccessStoreCc } from "./early-access-core.ts";
import { reconcileManualReleaseDates } from "./manual-release-dates";
import { mergeManualReleaseDates } from "./manual-release-dates-core.ts";
import { runWithProxyContext } from "./proxy";
import { collectUpcoming } from "./upcoming";
import type { IdentifiedSession } from "./types";

// Shared by the calendar page and CalendarFeed within one render pass; React
// cache() keeps the collection and manual-date reconciliation from running twice.
export const loadCalendarFeedData = cache(async (session: IdentifiedSession) => {
  return runWithProxyContext(session.proxyUrl, async () => {
    const collected = await collectUpcoming(session);
    const manualEntries = await reconcileManualReleaseDates(
      session.steamId,
      earlyAccessStoreCc(session.storeCc)
    );
    return {
      manualEntries,
      result: { ...collected, games: mergeManualReleaseDates(collected.games, manualEntries) },
    };
  });
});