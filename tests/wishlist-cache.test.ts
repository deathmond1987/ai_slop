import test from "node:test";
import assert from "node:assert/strict";
import { shortHash } from "../lib/aggregate-cache.ts";
import {
  WISHLIST_CACHE_ENVELOPE_VERSION,
  WISHLIST_CACHE_PREFIX,
  WISHLIST_CACHE_TTL_MS,
  WISHLIST_SOFT_CACHE_TTL_MS,
  unwrapWishlistCacheEntry,
  wishlistCacheKey,
  wishlistStoreCcHash,
  wrapWishlistCacheEntry,
} from "../lib/wishlist-cache-core.ts";

test("wishlist cache keys include normalized storeCc only when present", () => {
  const steamId = "10000000000000005";
  const base = `${WISHLIST_CACHE_PREFIX}${steamId}`;

  assert.equal(wishlistStoreCcHash(undefined), undefined);
  assert.equal(wishlistStoreCcHash(null), undefined);
  assert.equal(wishlistStoreCcHash(""), undefined);
  assert.equal(wishlistStoreCcHash("invalid"), undefined);
  assert.equal(wishlistStoreCcHash("DE"), shortHash("de"));
  assert.equal(wishlistStoreCcHash(" de "), shortHash("de"));

  assert.equal(wishlistCacheKey(steamId), base);
  assert.equal(wishlistCacheKey(steamId, wishlistStoreCcHash(null)), base);
  assert.equal(wishlistCacheKey(steamId, wishlistStoreCcHash("invalid")), base);
  assert.equal(
    wishlistCacheKey(steamId, wishlistStoreCcHash("DE")),
    `${base}:${shortHash("de")}`
  );
  assert.notEqual(
    wishlistCacheKey(steamId, wishlistStoreCcHash("DE")),
    wishlistCacheKey(steamId, wishlistStoreCcHash("FR"))
  );
});

test("wishlist cache keeps a 30 minute soft TTL inside a 24 hour hard row", () => {
  assert.equal(WISHLIST_CACHE_PREFIX, "wishlist:v3:");
  assert.equal(WISHLIST_SOFT_CACHE_TTL_MS, 30 * 60 * 1000);
  assert.equal(WISHLIST_CACHE_TTL_MS, 24 * 60 * 60 * 1000);
  assert.ok(WISHLIST_SOFT_CACHE_TTL_MS < WISHLIST_CACHE_TTL_MS);
});

test("wishlist cache entries carry a fetchedAt and soft expiry stamp", () => {
  const fetchedAt = Date.parse("2026-05-01T10:00:00.000Z");
  const envelope = wrapWishlistCacheEntry({ items: [], private: false }, WISHLIST_SOFT_CACHE_TTL_MS, fetchedAt);

  assert.equal(envelope.v, WISHLIST_CACHE_ENVELOPE_VERSION);
  assert.equal(envelope.fetchedAt, fetchedAt);
  assert.equal(envelope.softExpiresAt, fetchedAt + WISHLIST_SOFT_CACHE_TTL_MS);
  assert.deepEqual(envelope.value, { items: [], private: false });
});

test("wishlist cache reads report fresh until the soft expiry and stale after it", () => {
  const fetchedAt = Date.parse("2026-05-01T10:00:00.000Z");
  const envelope = wrapWishlistCacheEntry({ items: [{ appid: 1 }], private: false }, 1000, fetchedAt);

  assert.equal(unwrapWishlistCacheEntry(envelope, fetchedAt)?.state, "fresh");
  assert.equal(unwrapWishlistCacheEntry(envelope, fetchedAt + 999)?.state, "fresh");
  assert.equal(unwrapWishlistCacheEntry(envelope, fetchedAt + 1000)?.state, "stale");
  assert.equal(unwrapWishlistCacheEntry(envelope, fetchedAt + 60_000)?.state, "stale");

  const stale = unwrapWishlistCacheEntry(envelope, fetchedAt + 60_000);
  assert.deepEqual(stale?.value, { items: [{ appid: 1 }], private: false });
  assert.equal(stale?.fetchedAt, fetchedAt);
});

test("wishlist cache reads reject legacy or malformed rows instead of guessing", () => {
  assert.equal(unwrapWishlistCacheEntry(undefined), undefined);
  assert.equal(unwrapWishlistCacheEntry(null), undefined);
  assert.equal(unwrapWishlistCacheEntry("wishlist:v2"), undefined);
  assert.equal(unwrapWishlistCacheEntry({ items: [], private: false }), undefined);
  assert.equal(
    unwrapWishlistCacheEntry({
      v: WISHLIST_CACHE_ENVELOPE_VERSION,
      fetchedAt: "now",
      softExpiresAt: 1,
      value: null,
    }),
    undefined
  );
  assert.equal(
    unwrapWishlistCacheEntry({
      v: WISHLIST_CACHE_ENVELOPE_VERSION + 1,
      fetchedAt: 1,
      softExpiresAt: 2,
      value: null,
    }),
    undefined
  );
});