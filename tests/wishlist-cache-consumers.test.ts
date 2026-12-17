import "./register-test-resolver.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import {
  countCalls,
  pricedWishlist,
  pricelessWishlist,
  readEnvelope,
  seedLegacyWishlistRow,
  seedWishlist,
  waitForFreshRow,
  wishlistKey,
  withIsolatedCache,
} from "./isolated-steam-cache.ts";

const read = (relativePath: string) =>
  readFileSync(new URL(`../${relativePath}`, import.meta.url), "utf8");

const sourceFiles = (dir: string): string[] =>
  readdirSync(new URL(`../${dir}`, import.meta.url), { recursive: true, encoding: "utf8" })
    .filter((entry) => typeof entry === "string" && /\.(ts|tsx)$/.test(entry))
    .map((entry) => `${dir}/${entry.replace(/\\/g, "/")}`);

const jsonWishlist = (appid: number) =>
  Response.json({ response: { items: [{ appid }] } }, { status: 200, headers: { "x-eresult": "1" } });

const countWishlist = () =>
  Response.json({ response: { count: 1 } }, { status: 200, headers: { "x-eresult": "1" } });

const appdetailsWithPrice = (appid: number, name: string, finalCents: number) =>
  Response.json({
    [String(appid)]: {
      success: true,
      data: {
        name,
        type: "game",
        price_overview: { currency: "eur", initial: finalCents, final: finalCents, discount_percent: 0 },
      },
    },
  });

const labels = {
  label: "Wishlist",
  refreshing: "Refreshing…",
  refreshFailed: "Refresh failed",
  calculating: "Calculating…",
  private: "Private",
  unavailable: "Unavailable",
};

test("the wishlist cache row shape is owned by lib/wishlist.ts alone", () => {
  const touched = ["lib", "app", "components"].flatMap(sourceFiles);
  const keyReaders = touched.filter(
    (file) => !file.startsWith("lib/wishlist-cache-core.ts") && read(file).includes("wishlistCacheKey(")
  );
  assert.deepEqual(keyReaders, ["lib/wishlist.ts"]);

  const hardcodedPrefixes = touched.filter(
    (file) => !file.startsWith("lib/wishlist-cache-core.ts") && /wishlist:v\d+:/.test(read(file))
  );
  assert.deepEqual(hardcodedPrefixes, []);
});

test("cache invalidation keeps using the shared wishlist prefix", () => {
  for (const file of ["lib/steam.ts", "lib/auth-store.ts"]) {
    assert.ok(
      read(file).includes('deleteCacheByExactOrPrefix(`${WISHLIST_CACHE_PREFIX}${steamId}`)'),
      `${file} must invalidate the wishlist cache through the shared prefix constant`
    );
  }
});

test("the counter treats no_prices as terminal and keeps polling only for not_cached", () => {
  const counter = read("components/WishlistPriceCounter.tsx");
  const status = read("components/wishlist-counter-status.ts");

  assert.match(status, /isTerminalFailure[\s\S]*reason === "no_prices"/);
  assert.match(
    counter,
    /const shouldPoll =[\s\S]*?if \(!shouldPoll\) return;/,
    "the polling predicate must stay a single guarded block"
  );
  assert.ok(
    !counter.split("const shouldPoll =")[1]?.split("if (!shouldPoll) return;")[0]?.includes("no_prices"),
    "no_prices must stop the polling loop instead of refreshing forever"
  );
  assert.ok(counter.includes('totalReason === "not_cached"'));
});

test("buildWishlistCounterStatus maps every total state without english defaults", async () => {
  const { buildWishlistCounterStatus } = await import("../components/wishlist-counter-status.ts");
  const { formatMoney } = await import("../lib/money.ts");

  const money = buildWishlistCounterStatus(
    { ready: true, totalCents: 1500, discountTotalCents: 0, currency: "eur", items: [{ appid: 400, name: "Game", steamUrl: "", finalCents: 1500 }] },
    false,
    false,
    labels
  );
  assert.equal(money.kind, "money");
  assert.equal(money.value, formatMoney(1500, "eur"));
  assert.equal(money.isWorking, false);
  assert.equal(money.totalCents, 1500);

  const calculating = buildWishlistCounterStatus({ ready: false, reason: "not_cached" }, false, false, labels);
  assert.equal(calculating.kind, "calculating");
  assert.equal(calculating.isWorking, true);

  const refreshing = buildWishlistCounterStatus({ ready: false, reason: "not_cached" }, true, true, labels);
  assert.equal(refreshing.kind, "refreshing");

  const noPrices = buildWishlistCounterStatus({ ready: false, reason: "no_prices", items: [] }, false, false, labels);
  assert.equal(noPrices.kind, "unavailable");
  assert.equal(noPrices.isWorking, false);
  assert.equal(noPrices.value, labels.unavailable);

  for (const reason of ["wishlist_failed", "wishlist_unknown", "error"]) {
    const failed = buildWishlistCounterStatus({ ready: false, reason }, false, false, labels);
    assert.equal(failed.kind, "unavailable", `${reason} must stay terminal`);
    assert.equal(failed.isWorking, false);
  }

  const privateWishlist = buildWishlistCounterStatus({ ready: false, reason: "wishlist_private" }, false, false, labels);
  assert.equal(privateWishlist.kind, "private");
  assert.equal(privateWishlist.isWorking, false);

  const placeholder = buildWishlistCounterStatus({ ready: false }, false, false, labels);
  assert.equal(placeholder.kind, "placeholder");

  const discounted = buildWishlistCounterStatus(
    {
      ready: true,
      totalCents: 1000,
      discountTotalCents: 500,
      currency: "eur",
      items: [{ appid: 400, name: "Game", steamUrl: "", finalCents: 1000, discountPercent: 50 }],
    },
    false,
    false,
    labels
  );
  assert.equal(discounted.hasDiscount, true);
});

test("fetchWishlist serves a fresh cached row without calling Steam", async () => {
  await withIsolatedCache(() => new Response("not mocked", { status: 404 }), async (libs) => {
    const { fetchWishlist } = await import("../lib/wishlist.ts");
    const steamId = "10000000000000011";
    await seedWishlist(libs, steamId, "DE", pricedWishlist(400, "Cached Game", 1500));

    const result = await fetchWishlist(steamId, "DE");

    assert.deepEqual(result.items.map((item) => item.appid), [400]);
    assert.equal(result.private, false);
    assert.deepEqual(libs.calls, []);
  });
});

test("fetchWishlist treats a pre-envelope cache row as a miss and rewrites it", async () => {
  await withIsolatedCache(
    (url) => {
      if (url.pathname.includes("GetWishlistItemCount")) return countWishlist();
      if (url.pathname.includes("/GetWishlist/v1")) return jsonWishlist(501);
      if (url.pathname.includes("/api/appdetails")) {
        return appdetailsWithPrice(501, "Fresh Game", 5000);
      }
      return new Response("not mocked", { status: 404 });
    },
    async (libs) => {
      const { fetchWishlist } = await import("../lib/wishlist.ts");
      const steamId = "10000000000000012";
      await seedLegacyWishlistRow(libs, steamId, "DE", {
        items: [{ appid: 500, title: "Legacy Game" }],
        private: false,
        totalKnown: 1,
        status: "complete",
      });

      const result = await fetchWishlist(steamId, "DE");

      assert.deepEqual(result.items.map((item) => item.appid), [501]);
      const envelope = await readEnvelope(libs, wishlistKey(libs, steamId, "DE"));
      assert.equal(envelope?.v, 1);
      assert.ok(envelope && envelope.softExpiresAt > Date.now());
      const cached = await fetchWishlist(steamId, "DE");
      assert.deepEqual(cached.items.map((item) => item.appid), [501]);
    }
  );
});

test("fetchWishlist serves a stale row once and refreshes it in the background", async () => {
  await withIsolatedCache(
    (url) => {
      if (url.pathname.includes("GetWishlistItemCount")) return countWishlist();
      if (url.pathname.includes("/GetWishlist/v1")) return jsonWishlist(502);
      if (url.pathname.includes("/api/appdetails")) {
        return appdetailsWithPrice(502, "Newer Game", 6000);
      }
      return new Response("not mocked", { status: 404 });
    },
    async (libs) => {
      const { fetchWishlist } = await import("../lib/wishlist.ts");
      const steamId = "10000000000000013";
      const staleFetchedAt = await seedWishlist(
        libs,
        steamId,
        "DE",
        pricedWishlist(400, "Stale Game", 2500),
        { fetchedAt: Date.now() - libs.wishlistCacheCore.WISHLIST_SOFT_CACHE_TTL_MS - 60_000 }
      );
      const key = wishlistKey(libs, steamId, "DE");

      const stale = await fetchWishlist(steamId, "DE");
      assert.deepEqual(stale.items.map((item) => item.appid), [400]);

      const envelope = await waitForFreshRow(libs, key, staleFetchedAt);
      assert.deepEqual((envelope.value as { items: { appid: number }[] }).items.map((i) => i.appid), [502]);
      assert.equal(countCalls(libs.calls, "/GetWishlist/v1"), 1);

      const fresh = await fetchWishlist(steamId, "DE");
      assert.deepEqual(fresh.items.map((item) => item.appid), [502]);
      assert.equal(countCalls(libs.calls, "/GetWishlist/v1"), 1);
    }
  );
});

test("concurrent fetchWishlist calls still share one in-flight Steam request", async () => {
  await withIsolatedCache(
    (url) => {
      if (url.pathname.includes("GetWishlistItemCount")) return countWishlist();
      if (url.pathname.includes("/GetWishlist/v1")) return jsonWishlist(503);
      if (url.pathname.includes("/api/appdetails")) {
        return appdetailsWithPrice(503, "Shared Game", 7000);
      }
      return new Response("not mocked", { status: 404 });
    },
    async (libs) => {
      const { fetchWishlist } = await import("../lib/wishlist.ts");
      const steamId = "10000000000000014";

      const [first, second] = await Promise.all([fetchWishlist(steamId, "DE"), fetchWishlist(steamId, "DE")]);

      assert.deepEqual(first.items.map((item) => item.appid), [503]);
      assert.deepEqual(second.items.map((item) => item.appid), [503]);
      assert.equal(countCalls(libs.calls, "/GetWishlist/v1"), 1);
    }
  );
});

test("fetchWishlist refresh bypasses a stale appdetails cache row", async () => {
  await withIsolatedCache(
    (url) => {
      if (url.pathname.includes("GetWishlistItemCount")) return countWishlist();
      if (url.pathname.includes("/GetWishlist/v1")) return jsonWishlist(800);
      if (url.pathname.includes("/api/appdetails")) {
        return Response.json({
          "800": {
            success: true,
            data: {
              name: "Sale Game",
              type: "game",
              price_overview: { currency: "eur", initial: 10000, final: 8000, discount_percent: 20 },
            },
          },
        });
      }
      return new Response("not mocked", { status: 404 });
    },
    async (libs) => {
      const { fetchWishlist } = await import("../lib/wishlist.ts");
      const { appDetailsCacheKey } = await import("../lib/steam-core.ts");
      const steamId = "10000000000000019";
      await libs.cacheStore.cacheSet(
        appDetailsCacheKey(800, "DE"),
        {
          name: "Sale Game",
          type: "game",
          price_overview: { currency: "eur", initial: 10000, final: 10000, discount_percent: 0 },
        },
        6 * 60 * 60 * 1000
      );

      const result = await fetchWishlist(steamId, "DE", { refresh: true });

      assert.equal(countCalls(libs.calls, "/api/appdetails"), 1);
      const entry = result.details?.find((detail) => detail.appid === 800);
      const price = entry?.details?.price_overview;
      assert.equal(price?.initial, 10000);
      assert.equal(price?.final, 8000);
      assert.equal(price?.discount_percent, 20);
    }
  );
});

test("GET /api/wishlist-total refreshes a cold cache and stops on no_prices", async () => {
  await withIsolatedCache(
    (url) => {
      if (url.pathname.includes("GetWishlistItemCount")) return countWishlist();
      if (url.pathname.includes("/GetWishlist/v1")) return jsonWishlist(600);
      if (url.pathname.includes("/api/appdetails")) {
        return appdetailsWithPrice(600, "Route Game", 9000);
      }
      return new Response("not mocked", { status: 404 });
    },
    async (libs) => {
      const { __setSession } = await import("./session-stub.ts");
      const { GET } = await import("../app/api/wishlist-total/route.ts");
      const steamId = "10000000000000015";
      __setSession({ steamId, storeCc: "DE" });

      try {
        const cold = (await GET(new Request("http://localhost/api/wishlist-total"))) as Response;
        assert.equal(cold.status, 200);
        const coldBody = (await cold.json()) as { ready: boolean; totalCents?: number; reason?: string };
        assert.equal(coldBody.ready, true);
        assert.equal(coldBody.totalCents, 9000);
        assert.equal(countCalls(libs.calls, "/GetWishlist/v1"), 1);
      } finally {
        __setSession({ steamId: "76561198000000001" });
      }
    }
  );
});

test("GET /api/wishlist-total reports a fresh priceless wishlist without refetching", async () => {
  await withIsolatedCache(
    (url) => {
      if (url.pathname.includes("GetWishlistItemCount")) return countWishlist();
      if (url.pathname.includes("/GetWishlist/v1")) return jsonWishlist(601);
      if (url.pathname.includes("/api/appdetails")) {
        return Response.json({ "601": { success: true, data: { name: "No Price", type: "game" } } });
      }
      return new Response("not mocked", { status: 404 });
    },
    async (libs) => {
      const { __setSession } = await import("./session-stub.ts");
      const { GET } = await import("../app/api/wishlist-total/route.ts");
      const steamId = "10000000000000016";
      __setSession({ steamId, storeCc: "DE" });

      try {
        await seedWishlist(libs, steamId, "DE", pricelessWishlist(601, "No Price"));

        const response = (await GET(new Request("http://localhost/api/wishlist-total"))) as Response;
        assert.equal(response.status, 200);
        const body = (await response.json()) as { ready: boolean; reason?: string; totalCents?: number };
        assert.equal(body.ready, false);
        assert.equal(body.reason, "no_prices");
        assert.equal(body.totalCents, undefined);
        assert.deepEqual(libs.calls, []);
      } finally {
        __setSession({ steamId: "76561198000000001" });
      }
    }
  );
});

test("GET /api/wishlist-total turns a cold cache without prices into a terminal no_prices", async () => {
  await withIsolatedCache(
    (url) => {
      if (url.pathname.includes("GetWishlistItemCount")) return countWishlist();
      if (url.pathname.includes("/GetWishlist/v1")) return jsonWishlist(602);
      if (url.pathname.includes("/api/appdetails")) {
        return Response.json({ "602": { success: true, data: { name: "No Price", type: "game" } } });
      }
      return new Response("not mocked", { status: 404 });
    },
    async (libs) => {
      const { __setSession } = await import("./session-stub.ts");
      const { GET } = await import("../app/api/wishlist-total/route.ts");
      const steamId = "10000000000000017";
      __setSession({ steamId, storeCc: "DE" });

      try {
        const response = (await GET(new Request("http://localhost/api/wishlist-total"))) as Response;
        assert.equal(response.status, 200);
        const body = (await response.json()) as { ready: boolean; reason?: string };
        assert.equal(body.ready, false);
        assert.equal(body.reason, "no_prices");
        assert.ok(countCalls(libs.calls, "/GetWishlist/v1") >= 1);
      } finally {
        __setSession({ steamId: "76561198000000001" });
      }
    }
  );
});

test("carryForwardMissingWishlistDetails fills null details and never overwrites fresh ones", async () => {
  const { carryForwardMissingWishlistDetails } = await import("../lib/wishlist-core.ts");

  const fresh = {
    private: false,
    details: [
      { appid: 1, details: null },
      { appid: 2, details: { name: "Fresh" } },
      { appid: 3, details: null },
    ],
  };
  const fallback = {
    private: false,
    details: [
      { appid: 1, details: { name: "Old", price_overview: { final: 100 } } },
      { appid: 2, details: { name: "Older" } },
    ],
  };

  const merged = carryForwardMissingWishlistDetails(fresh, fallback);
  assert.deepEqual(merged.details?.[0], fallback.details[0]);
  assert.equal(merged.details?.[1], fresh.details[1]);
  assert.equal(merged.details?.[2]?.details, null);

  assert.equal(carryForwardMissingWishlistDetails(fresh, undefined), fresh);
  assert.equal(carryForwardMissingWishlistDetails(fresh, { ...fallback, private: true }), fresh);
  const withoutDetails = { ...fresh, details: undefined };
  assert.equal(carryForwardMissingWishlistDetails(withoutDetails, fallback), withoutDetails);
  assert.deepEqual(
    carryForwardMissingWishlistDetails(fresh, { private: false, details: [] }),
    fresh
  );
});

test("fetchWishlist refresh carries forward cached prices when appdetails fail", async () => {
  await withIsolatedCache(
    (url) => {
      if (url.pathname.includes("GetWishlistItemCount")) return countWishlist();
      if (url.pathname.includes("/GetWishlist/v1")) return jsonWishlist(810);
      if (url.pathname.includes("/api/appdetails")) {
        return Response.json({ "810": { success: false } });
      }
      return new Response("not mocked", { status: 404 });
    },
    async (libs) => {
      const { fetchWishlist } = await import("../lib/wishlist.ts");
      const steamId = "10000000000000020";
      await seedWishlist(libs, steamId, "DE", pricedWishlist(810, "Cached Game", 4321));

      const result = await fetchWishlist(steamId, "DE", { refresh: true });

      const entry = result.details?.find((detail) => detail.appid === 810);
      assert.equal(entry?.details?.price_overview?.final, 4321);

      const envelope = await readEnvelope(libs, wishlistKey(libs, steamId, "DE"));
      const cached = envelope?.value as {
        details?: { appid: number; details?: { price_overview?: { final: number } } }[];
      };
      assert.equal(
        cached.details?.find((detail) => detail.appid === 810)?.details?.price_overview?.final,
        4321
      );
    }
  );
});

test("the aggregate keeps working off a cached wishlist row", async () => {
  await withIsolatedCache(
    (url) => {
      if (url.pathname.includes("GetWishlistItemCount")) return countWishlist();
      if (url.pathname.includes("/GetWishlist/v1")) return jsonWishlist(700);
      if (url.pathname.includes("/api/appdetails")) {
        return appdetailsWithPrice(700, "Aggregate Game", 8000);
      }
      return new Response("not mocked", { status: 404 });
    },
    async (libs) => {
      const { collectUpcoming } = await import("../lib/upcoming.ts");
      const steamId = "10000000000000018";
      await seedWishlist(libs, steamId, "DE", pricedWishlist(700, "Aggregate Game", 8000));

      const result = await collectUpcoming({ steamId, storeCc: "DE" }, { tz: null });

      assert.ok(result.games.some((game) => game.appid === 700 && game.sources.includes("wishlist")));
      assert.equal(result.wishlistPrivate, false);
      assert.equal(
        countCalls(libs.calls, "/GetWishlist/v1"),
        0,
        "a fresh wishlist cache row must be reused by the aggregate build"
      );
    }
  );
});