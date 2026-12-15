import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { resetSteamStoreRateLimitState } from "../lib/steam-rate-limit.ts";

type CacheStore = typeof import("../lib/cache-store.ts");
type AggregateCache = typeof import("../lib/aggregate-cache.ts");
type Calendar = typeof import("../lib/calendar.ts");
type WishlistCacheCore = typeof import("../lib/wishlist-cache-core.ts");
type WishlistTotalCache = typeof import("../lib/wishlist-total-cache.ts");

export type IsolatedCache = {
  cacheStore: CacheStore;
  aggregateCache: AggregateCache;
  calendar: Calendar;
  wishlistCacheCore: WishlistCacheCore;
  wishlistTotalCache: WishlistTotalCache;
  calls: URL[];
};

export type EnvelopeLike = { v: number; fetchedAt: number; softExpiresAt: number; value: unknown };

const envKeys = [
  "DB_SQLITE_PATH",
  "STEAM_APPDETAILS_MIN_INTERVAL_MS",
  "STEAM_STORE_RATE_LIMIT_MAX_REQUESTS",
] as const;

export async function withIsolatedCache<T>(
  fetchStub: (url: URL) => Response,
  run: (libs: IsolatedCache) => Promise<T>
): Promise<T> {
  const tempDir = mkdtempSync(path.join(os.tmpdir(), "steam-calendar-isolated-cache-"));
  const originals = new Map<string, string | undefined>();
  const calls: URL[] = [];
  const originalFetch = globalThis.fetch;

  for (const key of envKeys) originals.set(key, process.env[key]);
  process.env.DB_SQLITE_PATH = path.join(tempDir, "cache.sqlite");
  process.env.STEAM_APPDETAILS_MIN_INTERVAL_MS = "0";
  process.env.STEAM_STORE_RATE_LIMIT_MAX_REQUESTS = "0";
  resetSteamStoreRateLimitState();

  globalThis.fetch = async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    calls.push(url);
    return fetchStub(url);
  };

  try {
    return await run({
      cacheStore: await import("../lib/cache-store.ts"),
      aggregateCache: await import("../lib/aggregate-cache.ts"),
      calendar: await import("../lib/calendar.ts"),
      wishlistCacheCore: await import("../lib/wishlist-cache-core.ts"),
      wishlistTotalCache: await import("../lib/wishlist-total-cache.ts"),
      calls,
    });
  } finally {
    globalThis.fetch = originalFetch;

    for (const key of envKeys) {
      const original = originals.get(key);
      if (original === undefined) delete process.env[key];
      else process.env[key] = original;
    }
    resetSteamStoreRateLimitState();
    rmSync(tempDir, { recursive: true, force: true });
  }
}

export function aggregateGame(appid: number, name: string, price?: { currency: string; initial: number; final: number }) {
  return {
    appid,
    name,
    sources: ["wishlist"] as const,
    releaseDate: null,
    dateSource: "steam" as const,
    steamUrl: `https://store.steampowered.com/app/${appid}/`,
    ...(price ? { price, priceCc: "de" } : {}),
  };
}

export async function seedAggregate(
  libs: IsolatedCache,
  steamId: string,
  storeCc: string,
  games: ReturnType<typeof aggregateGame>[]
) {
  const key = libs.aggregateCache.upcomingCacheKey(
    { steamId, apiKey: undefined, storeCc },
    libs.calendar.todayISO()
  );
  await libs.cacheStore.cacheSet(
    key,
    libs.aggregateCache.wrapUpcomingCacheEntry(
      {
        games,
        warnings: [],
        libraryAvailable: false,
        wishlistPrivate: false,
        wishlistPartial: false,
        wishlistShown: games.length,
        wishlistTotalKnown: games.length,
        wishlistStatus: "complete",
      },
      libs.aggregateCache.upcomingCacheTtlMs()
    ),
    libs.aggregateCache.UPCOMING_STALE_HARD_TTL_MS
  );
  return key;
}

export function pricedWishlist(appid: number, title: string, finalCents: number) {
  return {
    items: [{ appid, title }],
    private: false,
    totalKnown: 1,
    details: [
      {
        appid,
        details: {
          name: title,
          price_overview: {
            currency: "eur",
            initial: finalCents,
            final: finalCents,
            discount_percent: 0,
          },
        },
      },
    ],
    status: "complete",
  };
}

export function pricelessWishlist(appid: number, title: string) {
  return {
    items: [{ appid, title }],
    private: false,
    totalKnown: 1,
    details: [{ appid, details: { name: title } }],
    status: "complete",
  };
}

export function wishlistKey(libs: IsolatedCache, steamId: string, storeCc?: string | null) {
  return libs.wishlistCacheCore.wishlistCacheKey(
    steamId,
    libs.wishlistCacheCore.wishlistStoreCcHash(storeCc)
  );
}

export async function seedWishlist(
  libs: IsolatedCache,
  steamId: string,
  storeCc: string | null | undefined,
  result: unknown,
  options: { fetchedAt?: number; softTtlMs?: number } = {}
) {
  const fetchedAt = options.fetchedAt ?? Date.now();
  await libs.cacheStore.cacheSet(
    wishlistKey(libs, steamId, storeCc),
    libs.wishlistCacheCore.wrapWishlistCacheEntry(
      result,
      options.softTtlMs ?? libs.wishlistCacheCore.WISHLIST_SOFT_CACHE_TTL_MS,
      fetchedAt
    ),
    libs.wishlistCacheCore.WISHLIST_CACHE_TTL_MS
  );
  return fetchedAt;
}

export async function seedLegacyWishlistRow(
  libs: IsolatedCache,
  steamId: string,
  storeCc: string | null | undefined,
  result: unknown
) {
  await libs.cacheStore.cacheSet(wishlistKey(libs, steamId, storeCc), result, 60_000);
}

export async function readEnvelope(libs: IsolatedCache, key: string) {
  return libs.cacheStore.cacheGet<EnvelopeLike>(key);
}

export async function waitForFreshRow(
  libs: IsolatedCache,
  key: string,
  previousFetchedAt: number
): Promise<EnvelopeLike> {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const envelope = await readEnvelope(libs, key);
    if (envelope && envelope.fetchedAt > previousFetchedAt) return envelope;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  return assert.fail("the background refresh never rewrote the wishlist cache row");
}

export function countCalls(calls: URL[], needle: string): number {
  return calls.filter((url) => url.pathname.includes(needle)).length;
}