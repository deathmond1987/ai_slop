import { shortHash } from "./aggregate-cache.ts";
import { normalizeSteamStoreCc } from "./store-cc.ts";

/** How long a cached wishlist stays "fresh" for the UI before a background refresh. */
export const WISHLIST_SOFT_CACHE_TTL_MS = 30 * 60 * 1000;
/** How long the cache row survives in sqlite; a stale row is still servable. */
export const WISHLIST_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
export const WISHLIST_CACHE_PREFIX = "wishlist:v3:";
export const WISHLIST_CACHE_ENVELOPE_VERSION = 1;

export interface WishlistCacheEnvelope<T> {
  v: number;
  fetchedAt: number;
  softExpiresAt: number;
  value: T;
}

export interface WishlistCacheRead<T> {
  value: T;
  state: "fresh" | "stale";
  fetchedAt: number;
}

export function wrapWishlistCacheEntry<T>(
  value: T,
  softTtlMs: number,
  fetchedAt = Date.now()
): WishlistCacheEnvelope<T> {
  return {
    v: WISHLIST_CACHE_ENVELOPE_VERSION,
    fetchedAt,
    softExpiresAt: fetchedAt + softTtlMs,
    value,
  };
}

export function unwrapWishlistCacheEntry<T>(
  raw: unknown,
  now = Date.now()
): WishlistCacheRead<T> | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const candidate = raw as Partial<WishlistCacheEnvelope<T>>;
  if (candidate.v !== WISHLIST_CACHE_ENVELOPE_VERSION) return undefined;
  if (typeof candidate.fetchedAt !== "number") return undefined;
  if (typeof candidate.softExpiresAt !== "number") return undefined;
  return {
    value: candidate.value as T,
    state: candidate.softExpiresAt > now ? "fresh" : "stale",
    fetchedAt: candidate.fetchedAt,
  };
}

export function wishlistStoreCcHash(storeCc?: string | null): string | undefined {
  const normalizedStoreCc = normalizeSteamStoreCc(storeCc);
  return normalizedStoreCc ? shortHash(normalizedStoreCc) : undefined;
}

export function wishlistCacheKey(steamId: string, storeCcHash?: string): string {
  const base = `${WISHLIST_CACHE_PREFIX}${steamId}`;
  return storeCcHash ? `${base}:${storeCcHash}` : base;
}