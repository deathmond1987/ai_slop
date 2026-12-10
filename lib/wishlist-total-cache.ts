import "server-only";

import {
  UPCOMING_CACHE_PREFIX,
  readUpcomingCache,
  unwrapUpcomingCacheEntry,
  upcomingCacheKey,
} from "./aggregate-cache";
import { cacheGet, deleteCacheByExactOrPrefix, listCacheEntriesByExactOrPrefix } from "./cache-store";
import { todayISO } from "./calendar";
import { logDebug } from "./debug";
import { getOwnedGames } from "./steam";
import {
  APP_DETAILS_CACHE_PREFIX,
  OWNED_CACHE_PREFIX,
  STEAM_PROFILE_CACHE_PREFIX,
  ownedCacheKey,
} from "./steam-core";
import { normalizeSteamStoreCc } from "./store-cc";
import { parseAppid } from "./steam-app";
import { collectUpcoming, type UpcomingResult } from "./upcoming";
import type { IdentifiedSession, SteamSession } from "./types";
import {
  WISHLIST_CACHE_PREFIX,
  wishlistCacheKey,
  wishlistStoreCcHash,
} from "./wishlist-cache-core";
import { aggregateWishlistGuardReason, wishlistTotalGuardReason } from "./wishlist-core.ts";
import { fetchWishlist, type WishlistResult } from "./wishlist";
import {
  computeWishlistPriceTotal,
  filterWishlistPriceCandidatesByCurrentWishlist,
  markOwnedCandidates,
  mergeWishlistPriceCandidates,
  ownedAppIdSet,
  wishlistAppIdSetFromCacheResult,
  wishlistCandidatesFromCacheResult,
  wishlistCardFieldsFromUpcomingGame,
  wishlistItemEntriesFromCandidates,
  withWishlistCardFields,
  type OwnedAppIdEntryLike,
  type WishlistPriceCandidate,
  type WishlistTotalResponse,
} from "./wishlist-total";

function emptyTotal(items: WishlistTotalResponse["items"] = []): WishlistTotalResponse {
  return {
    ready: true,
    totalCents: 0,
    discountTotalCents: 0,
    discountCount: 0,
    count: 0,
    currency: null,
    items,
    discounts: [],
  };
}


function addCachedAppid(appids: Set<number>, value: unknown): void {
  const appid = parseAppid(value);
  if (appid !== undefined) appids.add(appid);
}

function addUpcomingAppids(appids: Set<number>, result: UpcomingResult): void {
  for (const game of result.games ?? []) {
    addCachedAppid(appids, game.appid);
    addCachedAppid(appids, game.fullgame?.appid);
  }
}

function addWishlistAppids(appids: Set<number>, result: WishlistResult): void {
  for (const item of result.items ?? []) {
    addCachedAppid(appids, item.appid);
  }
  for (const entry of result.details ?? []) {
    addCachedAppid(appids, entry.appid);
  }
}

async function clearWishlistTotalCaches(steamId: string): Promise<void> {
  const [aggregateEntries, wishlistEntries] = await Promise.all([
    listCacheEntriesByExactOrPrefix<unknown>(`${UPCOMING_CACHE_PREFIX}${steamId}`),
    listCacheEntriesByExactOrPrefix<WishlistResult>(`${WISHLIST_CACHE_PREFIX}${steamId}`),
  ]);

  const appids = new Set<number>();
  for (const entry of aggregateEntries) {
    const envelope = unwrapUpcomingCacheEntry<UpcomingResult>(entry.value);
    if (envelope) addUpcomingAppids(appids, envelope.value);
  }
  for (const entry of wishlistEntries) {
    addWishlistAppids(appids, entry.value);
  }

  await Promise.all([
    deleteCacheByExactOrPrefix(`${UPCOMING_CACHE_PREFIX}${steamId}`),
    ...[...appids].map((appid) => deleteCacheByExactOrPrefix(`${APP_DETAILS_CACHE_PREFIX}${appid}`)),
    deleteCacheByExactOrPrefix(`${OWNED_CACHE_PREFIX}${steamId}`),
    deleteCacheByExactOrPrefix(`${STEAM_PROFILE_CACHE_PREFIX}${steamId}`),
    deleteCacheByExactOrPrefix(`${WISHLIST_CACHE_PREFIX}${steamId}`),
  ]);
}

async function ownedAppIdsForSession(
  steamId: string,
  apiKey: string | undefined,
  refresh: boolean
): Promise<Set<number>> {
  if (!apiKey) return new Set<number>();

  try {
    if (refresh) {
      return ownedAppIdSet(await getOwnedGames(steamId, apiKey));
    }

    const owned = await cacheGet<OwnedAppIdEntryLike[]>(ownedCacheKey(steamId, apiKey));
    return ownedAppIdSet(owned);
  } catch (error) {
    logDebug("wishlistTotal.ownedCache.failed", { error: String(error) });
    return new Set<number>();
  }
}

function candidatesFromCaches(
  aggregate: UpcomingResult | undefined,
  wishlist: WishlistResult | undefined,
  normalizedStoreCc: string | undefined
): WishlistPriceCandidate[] {
  const aggregateCandidates: WishlistPriceCandidate[] = aggregate
    ? aggregate.games.map((game) =>
        withWishlistCardFields(
          {
            appid: game.appid,
            name: game.name,
            steamUrl: game.steamUrl,
            sources: game.sources,
            price: game.price,
            priceCc: game.priceCc,
          },
          wishlistCardFieldsFromUpcomingGame(game)
        )
      )
    : [];
  const wishlistCandidates = wishlist
    ? wishlistCandidatesFromCacheResult(wishlist, normalizedStoreCc)
    : [];

  return mergeWishlistPriceCandidates(aggregateCandidates, wishlistCandidates);
}

export async function getWishlistTotalForSession(
  session: SteamSession | null,
  options: { refresh?: boolean; force?: boolean } = {}
): Promise<WishlistTotalResponse> {
  const steamId = session?.steamId;
  if (!session || !steamId) {
    return { ready: false, reason: "signed_out" };
  }

  const refresh = options.refresh === true || options.force === true;
  if (options.force === true) {
    await clearWishlistTotalCaches(steamId);
  }
  const normalizedStoreCc = normalizeSteamStoreCc(session.storeCc);
  const identifiedSession: IdentifiedSession = { ...session, steamId };
  const aggregateKey = upcomingCacheKey(
    {
      steamId,
      apiKey: session.apiKey,
      storeCc: session.storeCc,
    },
    todayISO()
  );
  const wishlistKey = wishlistCacheKey(steamId, wishlistStoreCcHash(normalizedStoreCc));

  try {
    const aggregateEntry = await readUpcomingCache<UpcomingResult>(cacheGet, aggregateKey);
    let aggregate = aggregateEntry?.value;
    let wishlist = await cacheGet<WishlistResult>(wishlistKey);
    let wishlistCheckedForRefresh = false;

    if (!aggregate && !wishlist) {
      if (!refresh) {
        logDebug("wishlistTotal.not_cached", {
          steamId,
          storeCc: normalizedStoreCc,
          hasAggregate: false,
          hasWishlist: false,
        });
        return { ready: false, reason: "not_cached" };
      }

      try {
        aggregate = await collectUpcoming(identifiedSession);
        wishlist = await cacheGet<WishlistResult>(wishlistKey);
        wishlistCheckedForRefresh = true;
      } catch (error) {
        logDebug("wishlistTotal.refresh.failed", {
          steamId,
          storeCc: normalizedStoreCc,
          error: String(error),
        });
        return { ready: false, reason: "not_cached" };
      }
    }

    const shouldRefreshCaches = refresh && !wishlistCheckedForRefresh && !wishlist;

    if (shouldRefreshCaches) {
      try {
        wishlist = await fetchWishlist(steamId, normalizedStoreCc, { refresh: true });
      } catch (error) {
        logDebug("wishlistTotal.refreshWishlist.failed", {
          steamId,
          storeCc: normalizedStoreCc,
          error: String(error),
        });
        return { ready: false, reason: "wishlist_failed" };
      }
    }

    if (refresh && !wishlist) {
      logDebug("wishlistTotal.refreshWishlist.missing", {
        steamId,
        storeCc: normalizedStoreCc,
        hasAggregate: Boolean(aggregate),
      });
      return { ready: false, reason: "wishlist_failed" };
    }

    const guardReason = wishlist
      ? wishlistTotalGuardReason(wishlist)
      : aggregateWishlistGuardReason(aggregate, wishlist);
    if (guardReason) {
      logDebug("wishlistTotal.guard", {
        steamId,
        storeCc: normalizedStoreCc,
        reason: guardReason,
        hasAggregate: Boolean(aggregate),
        hasWishlist: Boolean(wishlist),
        aggregatePrivate: aggregate?.wishlistPrivate ?? null,
        aggregateStatus: aggregate?.wishlistStatus ?? null,
        wishlistPrivate: wishlist?.private ?? null,
        wishlistStatus: wishlist?.status ?? null,
      });
      return { ready: false, reason: guardReason };
    }

    const ownedAppIds = await ownedAppIdsForSession(steamId, session.apiKey, shouldRefreshCaches);
    const currentWishlistAppids = wishlist
      ? wishlistAppIdSetFromCacheResult(wishlist)
      : undefined;
    const candidates = markOwnedCandidates(
      filterWishlistPriceCandidatesByCurrentWishlist(
        candidatesFromCaches(aggregate, wishlist, normalizedStoreCc),
        currentWishlistAppids
      ),
      ownedAppIds
    );
    const items = wishlistItemEntriesFromCandidates(candidates);
    const total = computeWishlistPriceTotal(candidates, normalizedStoreCc);

    return total ? { ready: true, ...total, items } : emptyTotal(items);
  } catch (error) {
    logDebug("wishlistTotal.api.failed", { error: String(error) });
    return { ready: false, reason: "error" };
  }
}
