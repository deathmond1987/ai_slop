import "./register-test-resolver.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {
  countCalls,
  pricedWishlist,
  seedWishlist,
  withIsolatedCache,
} from "./isolated-steam-cache.ts";

const jsonWishlist = (appid: number) =>
  Response.json(
    { response: { items: [{ appid }] } },
    { status: 200, headers: { "x-eresult": "1" } }
  );

const countWishlist = () =>
  Response.json({ response: { count: 1 } }, { status: 200, headers: { "x-eresult": "1" } });

const privateWishlistResponse = () =>
  new Response("", { status: 403, headers: { "x-eresult": "8" } });

const failingAppdetails = (appid: number) =>
  Response.json({ [String(appid)]: { success: false } });

test("the forced-refresh failure classifier separates failures from in-flight and private states", async () => {
  const { isForcedWishlistRefreshFailure } = await import(
    "../components/wishlist-counter-status.ts"
  );

  assert.equal(isForcedWishlistRefreshFailure(false, { ready: true }), true, "http errors are failures");
  assert.equal(isForcedWishlistRefreshFailure(false, undefined), true);
  assert.equal(isForcedWishlistRefreshFailure(true, undefined), true, "an empty body is a failure");
  assert.equal(isForcedWishlistRefreshFailure(true, { ready: true }), false);

  for (const reason of ["no_prices", "wishlist_failed", "wishlist_unknown", "error"]) {
    assert.equal(
      isForcedWishlistRefreshFailure(true, { ready: false, reason }),
      true,
      `${reason} must count as a failed refresh`
    );
  }
  assert.equal(isForcedWishlistRefreshFailure(true, { ready: false }), true);

  assert.equal(
    isForcedWishlistRefreshFailure(true, { ready: false, reason: "wishlist_fetch_in_progress" }),
    false,
    "an in-flight refresh has not failed yet"
  );
  assert.equal(
    isForcedWishlistRefreshFailure(true, { ready: false, reason: "not_cached" }),
    false,
    "a cold cache is not a failure"
  );
  assert.equal(
    isForcedWishlistRefreshFailure(true, { ready: false, reason: "wishlist_private" }),
    false,
    "a private wishlist is not a failure"
  );
  assert.equal(
    isForcedWishlistRefreshFailure(true, { ready: false, reason: "wishlist_hidden" }),
    false,
    "the server's actual private reason must not count as a failure either"
  );
});

test("a private wishlist renders as private for both client and server reason spellings", async () => {
  const { buildWishlistCounterStatus } = await import(
    "../components/wishlist-counter-status.ts"
  );
  const labels = {
    label: "Wishlist",
    refreshing: "Refreshing…",
    refreshFailed: "Refresh failed",
    calculating: "Calculating…",
    private: "Private",
    unavailable: "Unavailable",
  };

  for (const reason of ["wishlist_private", "wishlist_hidden"]) {
    const status = buildWishlistCounterStatus({ ready: false, reason }, false, false, labels);
    assert.equal(status.kind, "private", `${reason} must render as private`);
    assert.equal(status.value, labels.private);
    assert.equal(status.isWorking, false);
  }
});

test("a forced refresh click recovers the total from carried-forward prices when appdetails fail", async () => {
  await withIsolatedCache(
    (url) => {
      if (url.pathname.includes("GetWishlistItemCount")) return countWishlist();
      if (url.pathname.includes("/GetWishlist/v1")) return jsonWishlist(820);
      if (url.pathname.includes("/api/appdetails")) return failingAppdetails(820);
      return new Response("not mocked", { status: 404 });
    },
    async (libs) => {
      const { __setSession } = await import("./session-stub.ts");
      const { GET } = await import("../app/api/wishlist-total/route.ts");
      const steamId = "10000000000000021";
      __setSession({ steamId, storeCc: "DE" });

      try {
        await seedWishlist(libs, steamId, "DE", pricedWishlist(820, "Cached Game", 4321));

        const response = (await GET(
          new Request("http://localhost/api/wishlist-total?refresh=1")
        )) as Response;
        assert.equal(response.status, 200);
        const body = (await response.json()) as {
          ready: boolean;
          totalCents?: number;
          reason?: string;
          items?: { appid: number }[];
        };
        assert.equal(body.ready, true, `expected a recovered total, got reason=${body.reason}`);
        assert.equal(body.totalCents, 4321);
        assert.deepEqual(body.items?.map((item) => item.appid), [820]);
      } finally {
        __setSession({ steamId: "76561198000000001" });
      }
    }
  );
});

test("a forced refresh on a private wishlist reports wishlist_hidden, not a failure", async () => {
  await withIsolatedCache(
    () => privateWishlistResponse(),
    async (libs) => {
      const { __setSession } = await import("./session-stub.ts");
      const { GET } = await import("../app/api/wishlist-total/route.ts");
      const { isForcedWishlistRefreshFailure } = await import(
        "../components/wishlist-counter-status.ts"
      );
      const steamId = "10000000000000022";
      __setSession({ steamId, storeCc: "DE" });

      try {
        const response = (await GET(
          new Request("http://localhost/api/wishlist-total?refresh=1")
        )) as Response;
        assert.equal(response.status, 200);
        const body = (await response.json()) as { ready: boolean; reason?: string };
        assert.equal(body.ready, false);
        assert.equal(body.reason, "wishlist_hidden");
        assert.equal(isForcedWishlistRefreshFailure(response.ok, body), false);
        assert.equal(countCalls(libs.calls, "/api/appdetails"), 0);
      } finally {
        __setSession({ steamId: "76561198000000001" });
      }
    }
  );
});