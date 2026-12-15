import { cacheGet } from "../lib/cache-store.ts";
import { isCacheableWishlistResult } from "../lib/wishlist-core.ts";
import {
  unwrapWishlistCacheEntry,
  wishlistCacheKey,
  wishlistStoreCcHash,
} from "../lib/wishlist-cache-core.ts";
import type { WishlistResult } from "../lib/wishlist.ts";

let calls = 0;
let failure: Error | null = new Error("wishlist-down-stub");

export async function fetchWishlist(): Promise<never> {
  calls += 1;
  if (failure) throw failure;
  throw new Error("wishlist-stub: no failure configured");
}

export async function readCachedWishlist(
  steamId: string,
  storeCc?: string | null
): Promise<{ result: WishlistResult; state: "fresh" | "stale" } | undefined> {
  const raw = await cacheGet<unknown>(wishlistCacheKey(steamId, wishlistStoreCcHash(storeCc)));
  const cached = unwrapWishlistCacheEntry<WishlistResult>(raw);
  if (!cached || !isCacheableWishlistResult(cached.value)) return undefined;
  return { result: cached.value, state: cached.state };
}

export function __wishlistStubCalls(): number {
  return calls;
}

export function __resetWishlistStub(): void {
  calls = 0;
  failure = new Error("wishlist-down-stub");
}