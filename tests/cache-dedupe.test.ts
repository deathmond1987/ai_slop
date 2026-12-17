import test from "node:test";
import assert from "node:assert/strict";
import { loadWithCacheAndDedupe } from "../lib/cached-dedupe.ts";
import {
  APP_DETAILS_NEGATIVE_TTL_MS,
  APP_DETAILS_TRANSIENT_MISS,
  APP_DETAILS_TTL_MS,
  APP_DETAILS_VOLATILE_TTL_MS,
  appDetailsCacheKey,
  appDetailsCacheTtl,
  ownedCacheKey,
  type AppDetailsTransientMiss,
} from "../lib/steam-core.ts";

function createCacheStore() {
  const values = new Map<string, unknown>();
  const sets: { key: string; value: unknown; ttlMs: number }[] = [];

  return {
    values,
    sets,
    get: async <T>(key: string) => values.get(key) as T | undefined,
    set: async (key: string, value: unknown, ttlMs: number) => {
      if (ttlMs <= 0) return;
      values.set(key, value);
      sets.push({ key, value, ttlMs });
    },
  };
}

test("loadWithCacheAndDedupe dedupes concurrent cache misses", async () => {
  const cache = createCacheStore();
  const pending = new Map<string, Promise<string>>();
  let calls = 0;

  const first = loadWithCacheAndDedupe({
    cacheKey: "game:1",
    pending,
    cacheGet: cache.get,
    cacheSet: cache.set,
    factory: async () => {
      calls += 1;
      await Promise.resolve();
      return "game";
    },
    ttlMs: 1000,
  });

  const second = loadWithCacheAndDedupe({
    cacheKey: "game:1",
    pending,
    cacheGet: cache.get,
    cacheSet: cache.set,
    factory: async () => {
      calls += 1;
      return "game";
    },
    ttlMs: 1000,
  });

  assert.deepEqual(await Promise.all([first, second]), ["game", "game"]);
  assert.equal(calls, 1);
  assert.equal(cache.values.get("game:1"), "game");
  assert.equal(cache.sets.length, 1);
  assert.equal(cache.sets[0].ttlMs, 1000);
  assert.equal(pending.size, 0);
});

test("loadWithCacheAndDedupe caches negative values and avoids repeat factory calls", async () => {
  const cache = createCacheStore();
  const pending = new Map<string, Promise<string | null>>();
  let calls = 0;

  const options = () => ({
    cacheKey: "steam:negative",
    pending,
    cacheGet: cache.get,
    cacheSet: cache.set,
    factory: async (): Promise<string | null> => {
      calls += 1;
      return null;
    },
    ttlMs: 900_000,
  });

  assert.equal(await loadWithCacheAndDedupe(options()), null);
  assert.equal(await loadWithCacheAndDedupe(options()), null);
  assert.equal(calls, 1);
  assert.equal(cache.values.get("steam:negative"), null);
  assert.equal(cache.sets[0].ttlMs, 900_000);
});

test("loadWithCacheAndDedupe bypassCache skips the cached row and rewrites it", async () => {
  const cache = createCacheStore();
  cache.values.set("appdetails:v2:4225980:kz", "stale-details");
  const pending = new Map<string, Promise<string>>();
  let calls = 0;

  const result = await loadWithCacheAndDedupe({
    cacheKey: "appdetails:v2:4225980:kz",
    pending,
    cacheGet: cache.get,
    cacheSet: cache.set,
    factory: async () => {
      calls += 1;
      return "fresh-details";
    },
    ttlMs: 1000,
    bypassCache: true,
  });

  assert.equal(result, "fresh-details");
  assert.equal(calls, 1);
  assert.equal(cache.values.get("appdetails:v2:4225980:kz"), "fresh-details");
  assert.equal(cache.sets.length, 1);
});

test("loadWithCacheAndDedupe without bypassCache serves the cached row", async () => {
  const cache = createCacheStore();
  cache.values.set("appdetails:v2:4225980:kz", "stale-details");
  const pending = new Map<string, Promise<string>>();
  let calls = 0;

  const result = await loadWithCacheAndDedupe({
    cacheKey: "appdetails:v2:4225980:kz",
    pending,
    cacheGet: cache.get,
    cacheSet: cache.set,
    factory: async () => {
      calls += 1;
      return "fresh-details";
    },
    ttlMs: 1000,
  });

  assert.equal(result, "stale-details");
  assert.equal(calls, 0);
});

test("loadWithCacheAndDedupe clears pending entries after factory rejection", async () => {
  const cache = createCacheStore();
  const pending = new Map<string, Promise<string>>();
  let calls = 0;

  await assert.rejects(
    loadWithCacheAndDedupe({
      cacheKey: "game:error",
      pending,
      cacheGet: cache.get,
      cacheSet: cache.set,
      factory: async () => {
        calls += 1;
        throw new Error("network");
      },
      ttlMs: 1000,
    }),
    /network/
  );

  assert.equal(calls, 1);
  assert.equal(pending.size, 0);
  assert.equal(cache.sets.length, 0);
});

test("loadWithCacheAndDedupe does not cache transient appdetails misses", async () => {
  const cache = createCacheStore();
  const pending = new Map<string, Promise<AppDetailsTransientMiss>>();
  let calls = 0;

  const options = () => ({
    cacheKey: "appdetails:v2:123:kz",
    pending,
    cacheGet: cache.get,
    cacheSet: cache.set,
    factory: async (): Promise<AppDetailsTransientMiss> => {
      calls += 1;
      return APP_DETAILS_TRANSIENT_MISS;
    },
    ttlMs: appDetailsCacheTtl,
  });

  assert.equal(await loadWithCacheAndDedupe(options()), APP_DETAILS_TRANSIENT_MISS);
  assert.equal(await loadWithCacheAndDedupe(options()), APP_DETAILS_TRANSIENT_MISS);
  assert.equal(calls, 2);
  assert.equal(cache.sets.length, 0);
  assert.equal(cache.values.get("appdetails:v2:123:kz"), undefined);
});

test("Steam appdetails cache TTLs distinguish negative, volatile and stable values", () => {
  assert.equal(appDetailsCacheTtl(null), APP_DETAILS_NEGATIVE_TTL_MS);
  assert.equal(appDetailsCacheTtl(APP_DETAILS_TRANSIENT_MISS), 0);
  assert.equal(
    appDetailsCacheTtl({ release_date: { date: "2027", coming_soon: false } }),
    APP_DETAILS_VOLATILE_TTL_MS
  );
  assert.equal(
    appDetailsCacheTtl({ release_date: { date: "2027-12-31", coming_soon: false } }),
    APP_DETAILS_VOLATILE_TTL_MS
  );
  assert.equal(
    appDetailsCacheTtl({ release_date: { date: "November 4, 2027", coming_soon: true } }),
    APP_DETAILS_VOLATILE_TTL_MS
  );
  assert.equal(
    appDetailsCacheTtl({ release_date: { date: "2026-11-04", coming_soon: false } }),
    APP_DETAILS_TTL_MS
  );
});

test("Steam cache keys use stable hashed key segments", () => {
  assert.equal(ownedCacheKey("10000000000000000", "steam-key", "hash123"), "owned:10000000000000000:hash123");
  assert.equal(appDetailsCacheKey(123), "appdetails:v2:123");
});

test("Steam appdetails cache keys are regional only when storeCc is present", () => {
  assert.equal(appDetailsCacheKey(123, null), "appdetails:v2:123");
  assert.equal(appDetailsCacheKey(123, "DE"), "appdetails:v2:123:de");
  assert.equal(appDetailsCacheKey(123, " de "), "appdetails:v2:123:de");
  assert.equal(appDetailsCacheKey(123, "invalid"), "appdetails:v2:123");
});

