import test from "node:test";
import assert from "node:assert/strict";
import {
  loadUpcomingWithCache,
  shortHash,
  UPCOMING_CACHE_PREFIX,
  UPCOMING_CACHE_TTL_MS,
  UPCOMING_STALE_HARD_TTL_MS,
  unwrapUpcomingCacheEntry,
  upcomingCacheKeyFromContext,
  upcomingCacheKeyFromHashes,
  upcomingStoreCcHash,
  wrapUpcomingCacheEntry,
} from "../lib/aggregate-cache.ts";
import type { UpcomingCacheContext } from "../lib/aggregate-cache.ts";

const steamId = "10000000000000000";
const today = "2026-11-03";

interface Fixture {
  source: string;
  warnings: string[];
}

function fixtureFor(source: string, warnings: string[] = []): Fixture {
  return { source, warnings };
}

function contextFor(overrides: Partial<UpcomingCacheContext> = {}): UpcomingCacheContext {
  return { steamId, today, ...overrides };
}

function createCacheFixture() {
  const values = new Map<string, unknown>();
  const sets: { key: string; value: unknown; ttlMs: number }[] = [];

  return {
    values,
    sets,
    get: async <T>(key: string) => values.get(key) as T | undefined,
    set: async (key: string, value: unknown, ttlMs: number) => {
      values.set(key, value);
      sets.push({ key, value, ttlMs });
    },
  };
}

type CacheFixture = ReturnType<typeof createCacheFixture>;

function cachedFixture(cache: CacheFixture, key: string): Fixture | undefined {
  return unwrapUpcomingCacheEntry<Fixture>(cache.values.get(key))?.value;
}

function seedStaleAggregate(
  cache: CacheFixture,
  key: string,
  value: Fixture,
  fetchedAt: number
): void {
  cache.values.set(
    key,
    wrapUpcomingCacheEntry(value, UPCOMING_CACHE_TTL_MS, fetchedAt)
  );
}

function tick(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

test("aggregate cache key uses stable short hashes and today", () => {
  const apiKeyHash = shortHash("api-key");
  const key = upcomingCacheKeyFromHashes(steamId, apiKeyHash, today);

  assert.equal(shortHash("api-key"), apiKeyHash);
  assert.equal(shortHash(undefined), "none");
  assert.ok(key.startsWith(UPCOMING_CACHE_PREFIX));
  assert.equal(
    key,
    `upcoming:v8:${steamId}:${apiKeyHash}:${today}`
  );
});

test("aggregate cache context keys normalize saved, null and undefined settings keys", () => {
  assert.equal(
    upcomingCacheKeyFromContext(contextFor()),
    upcomingCacheKeyFromHashes(steamId, "none", today)
  );
  assert.equal(
    upcomingCacheKeyFromContext(contextFor({ apiKey: null })),
    upcomingCacheKeyFromHashes(steamId, "none", today)
  );
  assert.equal(
    upcomingCacheKeyFromContext(contextFor({ apiKey: "steam-key" })),
    upcomingCacheKeyFromHashes(steamId, shortHash("steam-key"), today)
  );
});

test("keyless public and private wishlist states use the same aggregate cache key", async () => {
  const cache = createCacheFixture();
  const pending = new Map<string, Promise<Fixture>>();
  let calls = 0;

  const publicResult = await loadUpcomingWithCache<Fixture>({
    context: contextFor(),
    cacheGet: cache.get,
    cacheSet: cache.set,
    pending,
    factory: async () => {
      calls += 1;
      return fixtureFor("public-wishlist");
    },
  });

  const privateResult = await loadUpcomingWithCache<Fixture>({
    context: contextFor(),
    cacheGet: cache.get,
    cacheSet: cache.set,
    pending,
    factory: async () => {
      calls += 1;
      return fixtureFor("private-wishlist", ["wishlistHidden"]);
    },
  });

  const keylessKey = upcomingCacheKeyFromContext(contextFor());

  assert.deepEqual(publicResult, fixtureFor("public-wishlist"));
  assert.deepEqual(privateResult, publicResult);
  assert.equal(calls, 1);
  assert.equal(cache.sets.length, 1);
  assert.equal(cache.sets[0].ttlMs, UPCOMING_STALE_HARD_TTL_MS);
  assert.equal(cachedFixture(cache, keylessKey), publicResult);
  assert.equal(
    keylessKey,
    upcomingCacheKeyFromHashes(steamId, "none", today)
  );
});

test("missing and saved API keys use different aggregate cache entries", async () => {
  const cache = createCacheFixture();
  const pending = new Map<string, Promise<Fixture>>();
  let calls = 0;

  const missing = await loadUpcomingWithCache<Fixture>({
    context: contextFor(),
    cacheGet: cache.get,
    cacheSet: cache.set,
    pending,
    factory: async () => {
      calls += 1;
      return fixtureFor("missing-api", ["noApiKey"]);
    },
  });

  const saved = await loadUpcomingWithCache<Fixture>({
    context: contextFor({ apiKey: "steam-key" }),
    cacheGet: cache.get,
    cacheSet: cache.set,
    pending,
    factory: async () => {
      calls += 1;
      return fixtureFor("saved-api");
    },
  });

  const missingKey = upcomingCacheKeyFromContext(contextFor());
  const savedKey = upcomingCacheKeyFromContext(contextFor({ apiKey: "steam-key" }));

  assert.deepEqual(missing, fixtureFor("missing-api", ["noApiKey"]));
  assert.deepEqual(saved, fixtureFor("saved-api"));
  assert.notEqual(missingKey, savedKey);
  assert.equal(cachedFixture(cache, missingKey), missing);
  assert.equal(cachedFixture(cache, savedKey), saved);
  assert.equal(calls, 2);
});

test("saving and deleting settings keys returns aggregate cache to matching cached key states", async () => {
  const cache = createCacheFixture();
  const pending = new Map<string, Promise<Fixture>>();
  let calls = 0;
  let context = contextFor();

  async function load(source: string): Promise<Fixture> {
    return loadUpcomingWithCache<Fixture>({
      context,
      cacheGet: cache.get,
      cacheSet: cache.set,
      pending,
      factory: async () => {
        calls += 1;
        return fixtureFor(source);
      },
    });
  }

  const keyless = await load("missing-api");

  context = { ...context, apiKey: "steam-key" };
  const savedSteam = await load("saved-steam-key");

  context = { ...context, apiKey: null };
  const backToKeyless = await load("should-not-run");

  assert.deepEqual(keyless, fixtureFor("missing-api"));
  assert.deepEqual(backToKeyless, keyless);
  assert.deepEqual(savedSteam, fixtureFor("saved-steam-key"));
  assert.equal(calls, 2);
  assert.equal(cache.sets.length, 2);
});

test("month and view changes reuse aggregate cache because they are render-only params", async () => {
  const cache = createCacheFixture();
  const pending = new Map<string, Promise<Fixture>>();
  let calls = 0;
  const context = contextFor({ apiKey: "steam-key" });
  const key = upcomingCacheKeyFromContext(context);

  assert.ok(!key.includes("2026-12"));
  assert.ok(!key.includes("grid"));
  assert.ok(!key.includes("list"));

  const first = await loadUpcomingWithCache<Fixture>({
    context,
    cacheGet: cache.get,
    cacheSet: cache.set,
    pending,
    factory: async () => {
      calls += 1;
      return fixtureFor("render-cache");
    },
  });

  for (const month of ["2026-11", "2026-12"]) {
    for (const view of ["grid", "list"]) {
      const renderOnly = await loadUpcomingWithCache<Fixture>({
        context,
        cacheGet: cache.get,
        cacheSet: cache.set,
        pending,
        factory: async () => {
          calls += 1;
          return fixtureFor(`${month}-${view}`);
        },
      });

      assert.deepEqual(renderOnly, first);
    }
  }

  assert.equal(calls, 1);

  const concurrentCache = createCacheFixture();
  const concurrentPending = new Map<string, Promise<Fixture>>();
  let concurrentCalls = 0;
  const concurrentResults = await Promise.all(
    ["grid", "list"].map((view) =>
      loadUpcomingWithCache<Fixture>({
        context,
        cacheGet: concurrentCache.get,
        cacheSet: concurrentCache.set,
        pending: concurrentPending,
        factory: async () => {
          concurrentCalls += 1;
          return fixtureFor(`concurrent-${view}`);
        },
      })
    )
  );

  assert.deepEqual(concurrentResults[0], concurrentResults[1]);
  assert.equal(concurrentCalls, 1);
  assert.equal(concurrentPending.size, 0);
});

test("logout and login reuse aggregate cache only by steamId and current settings keys", async () => {
  const cache = createCacheFixture();
  const pending = new Map<string, Promise<Fixture>>();
  let calls = 0;

  const beforeLogout = await loadUpcomingWithCache<Fixture>({
    context: contextFor(),
    cacheGet: cache.get,
    cacheSet: cache.set,
    pending,
    factory: async () => {
      calls += 1;
      return fixtureFor("logged-in-before-logout");
    },
  });

  const afterLogout = await loadUpcomingWithCache<Fixture>({
    context: contextFor(),
    cacheGet: cache.get,
    cacheSet: cache.set,
    pending,
    factory: async () => {
      calls += 1;
      return fixtureFor("should-not-run-after-logout");
    },
  });

  const otherUser = await loadUpcomingWithCache<Fixture>({
    context: contextFor({ steamId: "10000000000000006" }),
    cacheGet: cache.get,
    cacheSet: cache.set,
    pending,
    factory: async () => {
      calls += 1;
      return fixtureFor("other-user");
    },
  });

  assert.deepEqual(afterLogout, beforeLogout);
  assert.notEqual(otherUser.source, beforeLogout.source);
  assert.equal(calls, 2);
});

test("aggregate cache keys include normalized storeCc only when present", () => {
  assert.equal(upcomingStoreCcHash(undefined), undefined);
  assert.equal(upcomingStoreCcHash(null), undefined);
  assert.equal(upcomingStoreCcHash(""), undefined);
  assert.equal(upcomingStoreCcHash("DE"), shortHash("de"));
  assert.equal(upcomingStoreCcHash("de"), shortHash("de"));
  assert.equal(upcomingStoreCcHash(" de "), shortHash("de"));
  assert.equal(upcomingStoreCcHash("invalid"), undefined);

  assert.equal(
    upcomingCacheKeyFromContext(contextFor({ storeCc: null })),
    upcomingCacheKeyFromHashes(steamId, "none", today)
  );
  assert.equal(
    upcomingCacheKeyFromContext(contextFor({ storeCc: "DE" })),
    upcomingCacheKeyFromHashes(steamId, "none", today, shortHash("de"))
  );
  assert.notEqual(
    upcomingCacheKeyFromContext(contextFor({ storeCc: "DE" })),
    upcomingCacheKeyFromContext(contextFor())
  );
  assert.notEqual(
    upcomingCacheKeyFromContext(contextFor({ storeCc: "DE" })),
    upcomingCacheKeyFromContext(contextFor({ storeCc: "FR" }))
  );
});

test("storeCc changes aggregate cache entries and null returns to default cache state", async () => {
  const cache = createCacheFixture();
  const pending = new Map<string, Promise<Fixture>>();
  let calls = 0;
  let context = contextFor();

  async function load(source: string): Promise<Fixture> {
    return loadUpcomingWithCache<Fixture>({
      context,
      cacheGet: cache.get,
      cacheSet: cache.set,
      pending,
      factory: async () => {
        calls += 1;
        return fixtureFor(source);
      },
    });
  }

  const defaultCache = await load("default");

  context = { ...context, storeCc: "DE" };
  const deCache = await load("de");

  context = { ...context, storeCc: "FR" };
  const frCache = await load("fr");

  context = { ...context, storeCc: null };
  const backToDefault = await load("should-not-run");

  assert.deepEqual(backToDefault, defaultCache);
  assert.notEqual(defaultCache, deCache);
  assert.notEqual(deCache, frCache);
  assert.equal(calls, 3);
  assert.equal(
    cachedFixture(cache, upcomingCacheKeyFromContext(contextFor())),
    defaultCache
  );
  assert.equal(
    cachedFixture(cache, upcomingCacheKeyFromContext(contextFor({ storeCc: "DE" }))),
    deCache
  );
  assert.equal(
    cachedFixture(cache, upcomingCacheKeyFromContext(contextFor({ storeCc: "FR" }))),
    frCache
  );
});

test("fresh aggregate is served without triggering a background refresh", async () => {
  const cache = createCacheFixture();
  const pending = new Map<string, Promise<Fixture>>();
  const context = contextFor();
  const key = upcomingCacheKeyFromContext(context);
  cache.values.set(
    key,
    wrapUpcomingCacheEntry(fixtureFor("fresh"), UPCOMING_CACHE_TTL_MS)
  );

  let factoryCalls = 0;
  const result = await loadUpcomingWithCache<Fixture>({
    context,
    cacheGet: cache.get,
    cacheSet: cache.set,
    pending,
    factory: async () => {
      factoryCalls += 1;
      return fixtureFor("other");
    },
  });

  assert.deepEqual(result, fixtureFor("fresh"));
  assert.equal(factoryCalls, 0);
  assert.equal(pending.size, 0);
  assert.equal(cache.sets.length, 0);
});

test("stale aggregate is served immediately while background refresh updates the cache", async () => {
  const cache = createCacheFixture();
  const pending = new Map<string, Promise<Fixture>>();
  const context = contextFor({ apiKey: "steam-key" });
  const key = upcomingCacheKeyFromContext(context);
  seedStaleAggregate(cache, key, fixtureFor("stale"), Date.now() - 600_000);

  let factoryCalls = 0;
  let releaseRefresh: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    releaseRefresh = resolve;
  });

  async function load(): Promise<Fixture> {
    return loadUpcomingWithCache<Fixture>({
      context,
      cacheGet: cache.get,
      cacheSet: cache.set,
      pending,
      factory: async () => {
        factoryCalls += 1;
        await gate;
        return fixtureFor("refreshed");
      },
    });
  }

  const first = await load();
  assert.deepEqual(first, fixtureFor("stale"));
  assert.equal(factoryCalls, 1);
  assert.equal(pending.size, 1);

  const second = await load();
  assert.deepEqual(second, fixtureFor("stale"));
  assert.equal(factoryCalls, 1);

  const inflight = pending.get(key);
  assert.ok(inflight);
  releaseRefresh();
  await inflight;
  await tick();

  assert.equal(pending.size, 0);
  assert.equal(cachedFixture(cache, key)?.source, "refreshed");

  const third = await load();
  assert.deepEqual(third, fixtureFor("refreshed"));
  assert.equal(factoryCalls, 1);
});

test("background refresh failure keeps serving the stale aggregate and reports the error", async () => {
  const cache = createCacheFixture();
  const pending = new Map<string, Promise<Fixture>>();
  const context = contextFor();
  const key = upcomingCacheKeyFromContext(context);
  seedStaleAggregate(cache, key, fixtureFor("stale"), Date.now() - 600_000);

  const errors: unknown[] = [];
  let failRefresh: (error: Error) => void = () => {};
  const gate = new Promise<Fixture>((_resolve, reject) => {
    failRefresh = reject;
  });

  async function load(): Promise<Fixture> {
    return loadUpcomingWithCache<Fixture>({
      context,
      cacheGet: cache.get,
      cacheSet: cache.set,
      pending,
      factory: async () => {
        await gate;
        return fixtureFor("never");
      },
      onRefreshError: (error) => {
        errors.push(error);
      },
    });
  }

  const first = await load();
  assert.deepEqual(first, fixtureFor("stale"));
  assert.equal(pending.size, 1);

  const inflight = pending.get(key);
  assert.ok(inflight);
  const failure = new Error("steam down");
  failRefresh(failure);
  await inflight.catch((error) => error);
  await tick();

  assert.deepEqual(errors, [failure]);
  assert.equal(pending.size, 0);
  assert.equal(cache.sets.length, 0);

  const second = await load();
  assert.deepEqual(second, fixtureFor("stale"));
});

test("stale aggregate without pending map still refreshes in background", async () => {
  const cache = createCacheFixture();
  const context = contextFor();
  const key = upcomingCacheKeyFromContext(context);
  seedStaleAggregate(cache, key, fixtureFor("stale"), Date.now() - 600_000);

  let factoryCalls = 0;
  let releaseRefresh: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    releaseRefresh = resolve;
  });

  const result = await loadUpcomingWithCache<Fixture>({
    context,
    cacheGet: cache.get,
    cacheSet: cache.set,
    factory: async () => {
      factoryCalls += 1;
      await gate;
      return fixtureFor("refreshed");
    },
  });

  assert.deepEqual(result, fixtureFor("stale"));
  assert.equal(factoryCalls, 1);

  releaseRefresh();
  await tick();
  assert.equal(cachedFixture(cache, key)?.source, "refreshed");
});
