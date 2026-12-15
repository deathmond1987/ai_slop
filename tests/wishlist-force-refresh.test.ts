import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { register } from "node:module";

register(new URL("./stubbed-steam-resolver.mjs", import.meta.url).href, import.meta.url);

const tempDir = mkdtempSync(path.join(os.tmpdir(), "steam-calendar-wishlist-force-"));
process.env.DB_SQLITE_PATH = path.join(tempDir, "steam-calendar.sqlite");

const { __resetStub, __stubCalls } = await import("./upcoming-stub.ts");
const { __resetWishlistStub, __wishlistStubCalls } = await import("./wishlist-stub.ts");
const { cacheGet, cacheSet } = await import("../lib/cache-store.ts");
const {
  UPCOMING_STALE_HARD_TTL_MS,
  upcomingCacheKey,
  wrapUpcomingCacheEntry,
} = await import("../lib/aggregate-cache.ts");
const { wishlistCacheKey, wrapWishlistCacheEntry } = await import("../lib/wishlist-cache-core.ts");
const { todayISO } = await import("../lib/calendar.ts");
const { getWishlistTotalForSession } = await import("../lib/wishlist-total-cache.ts");

test.after(() => {
  rmSync(tempDir, { recursive: true, force: true });
});

const steamId = "76561198000000001";
const session = { steamId };

test("L-03: a failed forced refresh keeps the previous wishlist caches", async () => {
  __resetStub();
  __resetWishlistStub();
  const aggregateKey = upcomingCacheKey(session, todayISO());
  const wishlistKey = wishlistCacheKey(steamId);
  await cacheSet(
    aggregateKey,
    wrapUpcomingCacheEntry({ games: [] }, 3_600_000),
    UPCOMING_STALE_HARD_TTL_MS
  );
  await cacheSet(
    wishlistKey,
    wrapWishlistCacheEntry({ items: [], private: false, totalKnown: 0 }, 3_600_000),
    3_600_000
  );

  const result = await getWishlistTotalForSession(session, { refresh: true, force: true });

  assert.ok(
    __stubCalls() >= 1,
    "a forced refresh must actually attempt a refetch instead of serving cache"
  );
  assert.ok(
    __wishlistStubCalls() >= 1,
    "a forced refresh must retry the wishlist fetch"
  );
  assert.equal(
    result.ready,
    true,
    "a failed forced refresh must fall back to the cached totals instead of not_cached"
  );
  assert.notEqual(
    await cacheGet(aggregateKey),
    undefined,
    "aggregate cache must survive a failed forced refresh"
  );
  assert.notEqual(
    await cacheGet(wishlistKey),
    undefined,
    "wishlist cache must survive a failed forced refresh"
  );
});