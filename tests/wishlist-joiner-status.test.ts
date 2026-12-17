import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const wishlist = readFileSync(new URL("../lib/wishlist.ts", import.meta.url), "utf8");

test("the in-flight wishlist promise is status-normalized before joiners see it", () => {
  // fetchWishlistUncached can return results without a status field; the owner
  // used to wrap only its own await, leaving deduped joiners with raw results.
  assert.match(
    wishlist,
    /fetchWishlistUncached\(steamId, normalizedStoreCc(?:, [^)]*)?\)\s*\.then\(\(result\) => withWishlistStatus\(result\)\)\s*\.finally/
  );
  assert.match(wishlist, /pendingWishlist\.set\(pendingKey, promise\);\s*\n\s*const result = await promise;/);
});