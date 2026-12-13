let calls = 0;
let failure: Error | null = new Error("wishlist-down-stub");

export async function fetchWishlist(): Promise<never> {
  calls += 1;
  if (failure) throw failure;
  throw new Error("wishlist-stub: no failure configured");
}

export function __wishlistStubCalls(): number {
  return calls;
}

export function __resetWishlistStub(): void {
  calls = 0;
  failure = new Error("wishlist-down-stub");
}