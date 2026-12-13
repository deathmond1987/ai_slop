import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register(new URL("./ts-extension-resolver.mjs", import.meta.url).href, import.meta.url);

const {
  loadUpcomingWithCache,
  upcomingCacheKeyFromHashes,
  wrapUpcomingCacheEntry,
} = await import("../lib/aggregate-cache.ts");

const context = { steamId: "76561198000000001", today: "2026-06-30" };
const cacheKey = upcomingCacheKeyFromHashes(context.steamId, "none", context.today);

function makeStore() {
  const store = new Map<string, unknown>();
  return {
    store,
    cacheGet: async <T>(key: string): Promise<T | undefined> =>
      store.get(key) as T | undefined,
    cacheSet: async (key: string, value: unknown): Promise<void> => {
      store.set(key, value);
    },
  };
}

test("force bypasses the fresh aggregate cache and swaps in the rebuilt value", async () => {
  const { store, cacheGet, cacheSet } = makeStore();
  store.set(cacheKey, wrapUpcomingCacheEntry({ games: [] }, 60_000));
  let factoryCalls = 0;
  const factory = async (): Promise<{ games: { appid: number }[] }> => {
    factoryCalls += 1;
    return { games: [{ appid: 42 }] };
  };

  const served = await loadUpcomingWithCache({
    context,
    cacheGet,
    cacheSet,
    factory,
    ttlMs: 60_000,
  });
  assert.equal(factoryCalls, 0, "a fresh cache hit must not refetch");
  assert.deepEqual(served, { games: [] });

  const forced = await loadUpcomingWithCache({
    context,
    cacheGet,
    cacheSet,
    factory,
    ttlMs: 60_000,
    force: true,
  });
  assert.equal(factoryCalls, 1, "force must refetch even when the cache is fresh");
  assert.deepEqual(forced, { games: [{ appid: 42 }] });
  const envelope = store.get(cacheKey) as { value: { games: { appid: number }[] } };
  assert.equal(envelope.value.games[0].appid, 42, "the rebuilt value must replace the cached one");
});

test("a failed forced refresh rejects without touching the cached value", async () => {
  const { store, cacheGet, cacheSet } = makeStore();
  store.set(cacheKey, wrapUpcomingCacheEntry({ games: [] }, 60_000));

  await assert.rejects(
    loadUpcomingWithCache({
      context,
      cacheGet,
      cacheSet,
      ttlMs: 60_000,
      force: true,
      factory: async (): Promise<{ games: { appid: number }[] }> => {
        throw new Error("steam-down");
      },
    })
  );

  const envelope = store.get(cacheKey) as { value: { games: unknown[] } };
  assert.equal(envelope.value.games.length, 0, "the cached value must survive a failed refetch");
});