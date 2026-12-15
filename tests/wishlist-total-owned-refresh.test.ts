import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";
import { resetSteamStoreRateLimitState } from "../lib/steam-rate-limit.ts";

register(new URL("./ts-extension-resolver.mjs", import.meta.url).href, import.meta.url);

test("N-05: a forced wishlist-total refresh reloads the owned games instead of serving the stale cache", async () => {
  const tempDir = mkdtempSync(path.join(os.tmpdir(), "steam-calendar-wishlist-owned-"));
  const originalFetch = globalThis.fetch;
  const originalDbSqlitePath = process.env.DB_SQLITE_PATH;
  const originalAppDetailsMinIntervalMs = process.env.STEAM_APPDETAILS_MIN_INTERVAL_MS;
  const originalSteamStoreRateLimitMaxRequests =
    process.env.STEAM_STORE_RATE_LIMIT_MAX_REQUESTS;

  process.env.DB_SQLITE_PATH = path.join(tempDir, "cache.sqlite");
  process.env.STEAM_APPDETAILS_MIN_INTERVAL_MS = "0";
  process.env.STEAM_STORE_RATE_LIMIT_MAX_REQUESTS = "0";
  resetSteamStoreRateLimitState();

  const steamId = "10000000000000001";
  const apiKey = "shared-owned-test-key";
  const storeCc = "de";
  const session = { steamId, apiKey, storeCc };
  const purchasedAppid = 200;

  globalThis.fetch = async (input: RequestInfo | URL) => {
    const url = new URL(String(input));

    if (url.pathname.includes("IPlayerService/GetOwnedGames")) {
      return Response.json({
        response: {
          games: [
            { appid: 100, name: "Old Game", playtime_forever: 5 },
            { appid: purchasedAppid, name: "Purchased Game", playtime_forever: 0 },
          ],
        },
      });
    }

    if (url.pathname.includes("GetWishlistItemCount")) {
      return Response.json(
        { response: { count: 1 } },
        { status: 200, headers: { "x-eresult": "1" } }
      );
    }

    if (url.pathname.includes("GetWishlist")) {
      return Response.json(
        { response: { items: [{ appid: purchasedAppid }] } },
        { status: 200, headers: { "x-eresult": "1" } }
      );
    }

    if (url.pathname.includes("/api/appdetails")) {
      return Response.json({
        [String(purchasedAppid)]: {
          success: true,
          data: {
            name: "Purchased Game",
            type: "game",
            price_overview: {
              currency: "eur",
              initial: 2000,
              final: 2000,
              discount_percent: 0,
            },
            release_date: {
              date: "2025-01-01",
              coming_soon: false,
            },
          },
        },
      });
    }

    return new Response("not mocked", { status: 404 });
  };

  try {
    const { cacheGet, cacheSet } = await import("../lib/cache-store.ts");
    const { todayISO } = await import("../lib/calendar.ts");
    const {
      upcomingCacheKey,
      upcomingCacheTtlMs,
      wrapUpcomingCacheEntry,
      UPCOMING_STALE_HARD_TTL_MS,
    } = await import("../lib/aggregate-cache.ts");
    const { ownedCacheKey } = await import("../lib/steam-core.ts");
    const { wishlistCacheKey, wishlistStoreCcHash, wrapWishlistCacheEntry } = await import(
      "../lib/wishlist-cache-core.ts"
    );
    const { getWishlistTotalForSession } = await import("../lib/wishlist-total-cache.ts");

    const ownedKey = ownedCacheKey(steamId, apiKey);
    await cacheSet(
      ownedKey,
      [{ appid: 100, name: "Old Game", playtime_forever: 5 }],
      10 * 60 * 1000
    );

    const aggregateKey = upcomingCacheKey({ steamId, apiKey, storeCc }, todayISO());
    await cacheSet(
      aggregateKey,
      wrapUpcomingCacheEntry(
        {
          games: [
            {
              appid: purchasedAppid,
              name: "Purchased Game",
              sources: ["wishlist"],
              releaseDate: null,
              dateSource: "steam",
              steamUrl: `https://store.steampowered.com/app/${purchasedAppid}/`,
              price: { currency: "eur", initial: 2000, final: 2000 },
              priceCc: "de",
            },
          ],
          warnings: [],
          libraryAvailable: false,
          wishlistPrivate: false,
          wishlistPartial: false,
          wishlistShown: 1,
          wishlistTotalKnown: 1,
          wishlistStatus: "complete",
        },
        upcomingCacheTtlMs()
      ),
      UPCOMING_STALE_HARD_TTL_MS
    );

    await cacheSet(
      wishlistCacheKey(steamId, wishlistStoreCcHash(storeCc)),
      wrapWishlistCacheEntry(
        {
          items: [{ appid: purchasedAppid, title: "Purchased Game" }],
          private: false,
          totalKnown: 1,
          status: "complete",
        },
        10 * 60 * 1000
      ),
      10 * 60 * 1000
    );

    const result = await getWishlistTotalForSession(session, { force: true });

    assert.equal(result.ready, true);
    assert.equal(
      result.count,
      0,
      "the game purchased from the wishlist must be excluded from the refreshed total"
    );
    assert.equal(result.totalCents, 0);

    const ownedAfter = await cacheGet<{ appid: number }[]>(ownedKey);
    assert.ok(
      ownedAfter?.some((game) => game.appid === purchasedAppid),
      "the forced refresh must repopulate the owned cache from Steam, not keep the stale entry"
    );
  } finally {
    globalThis.fetch = originalFetch;

    if (originalDbSqlitePath === undefined) {
      delete process.env.DB_SQLITE_PATH;
    } else {
      process.env.DB_SQLITE_PATH = originalDbSqlitePath;
    }

    if (originalAppDetailsMinIntervalMs === undefined) {
      delete process.env.STEAM_APPDETAILS_MIN_INTERVAL_MS;
    } else {
      process.env.STEAM_APPDETAILS_MIN_INTERVAL_MS = originalAppDetailsMinIntervalMs;
    }

    if (originalSteamStoreRateLimitMaxRequests === undefined) {
      delete process.env.STEAM_STORE_RATE_LIMIT_MAX_REQUESTS;
    } else {
      process.env.STEAM_STORE_RATE_LIMIT_MAX_REQUESTS = originalSteamStoreRateLimitMaxRequests;
    }
    resetSteamStoreRateLimitState();

    rmSync(tempDir, { recursive: true, force: true });
  }
});