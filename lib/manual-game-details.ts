import "server-only";
import { cacheGetMany, cacheSetMany } from "./cache-store";
import { logDebug, sanitizeDebugError } from "./debug";
import { getAppDetails, type AppDetails } from "./steam";
import { appDetailsCacheKey, MANUAL_DETAILS_CACHE_PREFIX } from "./steam-core";
import { normalizeSteamStoreCc } from "./store-cc";
import type { IdentifiedSession, UpcomingGame } from "./types";
import { applyManualGameDetails } from "./upcoming-candidates";

const MANUAL_DETAILS_TTL_MS = 24 * 60 * 60 * 1000;

function manualDetailsCacheKey(steamId: string, appid: number): string {
  return `${MANUAL_DETAILS_CACHE_PREFIX}${steamId}:${appid}`;
}

/**
 * Adds Steam store metadata (genres, type, developer, publisher, price) to
 * manual Early Access entries that have no collected counterpart, so their
 * cards do not look empty. Collected games (wishlist/library) are returned
 * untouched, and the manual release date is never modified.
 */
export async function enrichManualOnlyGames(
  session: IdentifiedSession,
  collectedGames: readonly UpcomingGame[],
  mergedGames: UpcomingGame[]
): Promise<UpcomingGame[]> {
  const collectedAppids = new Set(collectedGames.map((game) => game.appid));
  const targets = mergedGames.filter((game) => !collectedAppids.has(game.appid));
  if (targets.length === 0) return mergedGames;

  const steamId = session.steamId;
  const normalizedStoreCc = normalizeSteamStoreCc(session.storeCc);
  const keyByAppid = new Map(
    targets.map((game) => [game.appid, manualDetailsCacheKey(steamId, game.appid)])
  );
  const detailsByAppid = new Map<number, AppDetails | null>();

  const cached = await cacheGetMany([...keyByAppid.values()]);
  const missingAppids: number[] = [];
  for (const [appid, key] of keyByAppid) {
    if (cached.has(key)) {
      detailsByAppid.set(appid, cached.get(key) as AppDetails | null);
    } else {
      missingAppids.push(appid);
    }
  }

  if (missingAppids.length > 0) {
    try {
      const fetched = await getAppDetails(missingAppids, {
        concurrency: 3,
        priority: "low",
        storeCc: normalizedStoreCc,
        steamId,
      });
      const nullAppids = missingAppids.filter((appid) => (fetched.get(appid) ?? null) === null);
      const confirmedNullAppids = new Set<number>();
      if (nullAppids.length > 0) {
        const appDetailsKeyByAppid = new Map(
          nullAppids.map((appid) => [appid, appDetailsCacheKey(appid, normalizedStoreCc)])
        );
        const appDetailsEntries = await cacheGetMany([...appDetailsKeyByAppid.values()]);
        for (const [appid, key] of appDetailsKeyByAppid) {
          if (appDetailsEntries.has(key) && appDetailsEntries.get(key) === null) {
            confirmedNullAppids.add(appid);
          }
        }
      }
      const cacheEntries: { key: string; value: unknown; ttlMs: number }[] = [];
      for (const appid of missingAppids) {
        const details = fetched.get(appid) ?? null;
        detailsByAppid.set(appid, details);
        if (details === null && !confirmedNullAppids.has(appid)) continue;
        cacheEntries.push({
          key: manualDetailsCacheKey(steamId, appid),
          value: details,
          ttlMs: MANUAL_DETAILS_TTL_MS,
        });
      }
      await cacheSetMany(cacheEntries);
    } catch (error) {
      logDebug("manualDetails.failed", {
        requested: missingAppids.length,
        error: sanitizeDebugError(error),
      });
    }
  }

  let enriched = 0;
  const out = mergedGames.map((game) => {
    if (!detailsByAppid.has(game.appid)) return game;
    const next = applyManualGameDetails(
      game,
      detailsByAppid.get(game.appid) ?? null,
      normalizedStoreCc
    );
    if (next !== game) enriched += 1;
    return next;
  });
  logDebug("manualDetails.applied", { targets: targets.length, enriched });
  return out;
}