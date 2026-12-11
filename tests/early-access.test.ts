import test from "node:test";
import assert from "node:assert/strict";
import {
  EARLY_ACCESS_DEFAULT_STORE_CC,
  EARLY_ACCESS_DEFAULT_TIMEOUT_MS,
  EARLY_ACCESS_MAX_TIMEOUT_MS,
  EARLY_ACCESS_OWNED_CACHE_PREFIX,
  applyEarlyAccessBlacklist,
  applyEarlyAccessDetails,
  earlyAccessBlacklistDeleteManySql,
  earlyAccessGameToUpcoming,
  earlyAccessStoreCc,
  earlyAccessTimeoutMs,
  normalizeEarlyAccessGame,
} from "../lib/early-access-core.ts";

function withEnv<T>(name: string, value: string, fn: () => T): T {
  const old = process.env[name];
  process.env[name] = value;
  try {
    return fn();
  } finally {
    if (old === undefined) delete process.env[name];
    else process.env[name] = old;
  }
}

test("earlyAccessStoreCc normalizes session storeCc before defaults", () => {
  assert.equal(earlyAccessStoreCc("DE"), "de");
  assert.equal(earlyAccessStoreCc("  kZ  "), "kz");
  assert.equal(earlyAccessStoreCc("invalid"), EARLY_ACCESS_DEFAULT_STORE_CC);
});

test("earlyAccessTimeoutMs defaults are bounded", () => {
  const key = "EARLY_ACCESS_TIMEOUT_MS";
  const previous = process.env[key];
  try {
    delete process.env[key];
    assert.equal(earlyAccessTimeoutMs(), EARLY_ACCESS_DEFAULT_TIMEOUT_MS);
    assert.equal(withEnv(key, "7000", () => earlyAccessTimeoutMs()), 7000);
    assert.equal(
      withEnv(key, String(EARLY_ACCESS_MAX_TIMEOUT_MS + 1), () => earlyAccessTimeoutMs()),
      EARLY_ACCESS_MAX_TIMEOUT_MS
    );
    assert.equal(withEnv(key, "0", () => earlyAccessTimeoutMs()), EARLY_ACCESS_DEFAULT_TIMEOUT_MS);
    assert.equal(withEnv(key, "-1", () => earlyAccessTimeoutMs()), EARLY_ACCESS_DEFAULT_TIMEOUT_MS);
    assert.equal(withEnv(key, "nope", () => earlyAccessTimeoutMs()), EARLY_ACCESS_DEFAULT_TIMEOUT_MS);
  } finally {
    if (previous === undefined) delete process.env[key];
    else process.env[key] = previous;
  }
});

test("normalizeEarlyAccessGame builds store URLs and safe names", () => {
  const base = normalizeEarlyAccessGame({ appid: 362890, name: null, playtime_forever: 60 });
  assert.equal(base.name, "Steam App 362890");
  assert.equal(base.steamUrl, "https://store.steampowered.com/app/362890/");
  assert.equal(base.playtimeForever, 60);
  assert.equal(normalizeEarlyAccessGame({ appid: 1, name: "  Black Mesa  " }).name, "Black Mesa");
  assert.equal(normalizeEarlyAccessGame({ appid: 1, playtime_forever: -5 }).playtimeForever, 0);
});

test("earlyAccessGameToUpcoming maps Early Access games into calendar cards", () => {
  const upcoming = earlyAccessGameToUpcoming({
    appid: 892970,
    name: "Valheim",
    steamUrl: "https://store.steampowered.com/app/892970/",
    headerImage: "https://example.test/header.jpg",
    playtimeForever: 120,
    releaseDate: "2021-02-02",
    releaseYear: 2021,
    steamType: "game",
    isFree: false,
    steamGenres: ["Action", "Adventure"],
  });

  assert.equal(upcoming.appid, 892970);
  assert.equal(upcoming.name, "Valheim");
  assert.deepEqual(upcoming.sources, ["library"]);
  assert.equal(upcoming.releaseDate, "2021-02-02");
  assert.equal(upcoming.dateSource, "steam");
  assert.equal(upcoming.headerImage, "https://example.test/header.jpg");
  assert.deepEqual(upcoming.genres, ["Action", "Adventure"]);
  assert.equal(upcoming.isEarlyAccess, true);

  const noDate = earlyAccessGameToUpcoming({ appid: 1, name: "A", steamUrl: "https://store.steampowered.com/app/1/" });
  assert.equal(noDate.releaseDate, null);
  assert.equal(noDate.dateSource, "unknown");
  assert.equal(noDate.genres, undefined);
  assert.equal(noDate.isEarlyAccess, true);
  const yearOnly = earlyAccessGameToUpcoming({ appid: 1, name: "A", steamUrl: "x", releaseYear: 2027 });
  assert.equal(yearOnly.dateSource, "steamYear");
});

test("applyEarlyAccessDetails adds store genres without touching other fields", () => {
  const base = normalizeEarlyAccessGame({ appid: 362890, name: "Black Mesa", playtime_forever: 10 });

  const enriched = applyEarlyAccessDetails(base, {
    genres: [
      { description: "Action" },
      { description: "Indie" },
      { description: "" },
      {},
    ],
  });
  assert.deepEqual(enriched.steamGenres, ["Action", "Indie"]);
  assert.equal(enriched.name, base.name);
  assert.equal(enriched.playtimeForever, base.playtimeForever);
  assert.notEqual(enriched, base);

  const many = applyEarlyAccessDetails(base, {
    genres: Array.from({ length: 9 }, (_, i) => ({ description: `Genre ${i}` })),
  });
  assert.equal(many.steamGenres?.length, 6);

  assert.equal(applyEarlyAccessDetails(base, null), base);
  assert.equal(applyEarlyAccessDetails(base, undefined), base);
  assert.equal(applyEarlyAccessDetails(base, {}), base);
  assert.equal(applyEarlyAccessDetails(base, { genres: [] }), base);
  assert.equal(applyEarlyAccessDetails(base, { genres: [{ description: "" }] }), base);
});

test("owned early access cache prefix is versioned", () => {
  assert.equal(EARLY_ACCESS_OWNED_CACHE_PREFIX, "earlyaccess:owned:details:v4:");
});

test("earlyAccessBlacklistDeleteManySql expands one placeholder per appid", () => {
  assert.match(earlyAccessBlacklistDeleteManySql(3), /appid IN \(\?,\?,\?\)/);
  assert.match(earlyAccessBlacklistDeleteManySql(0), /appid IN \(\?\)/);
});

test("early access blacklist hides games without mutating the result", async () => {
  const { applyEarlyAccessBlacklist: apply, EARLY_ACCESS_BLACKLIST_TABLE_SQL } = await import(
    "../lib/early-access-core.ts"
  );
  assert.equal(apply, applyEarlyAccessBlacklist);
  const result = { ready: true, games: [{ appid: 1, name: "A" }, { appid: 2, name: "B" }] } as never as {
    ready: boolean;
    games: { appid: number; name: string }[];
  };
  const filtered = apply(result as never, new Set([2])) as typeof result;
  assert.deepEqual(filtered.games.map((g) => g.appid), [1]);
  assert.equal(result.games.length, 2);
  assert.equal(apply(result as never, new Set()), result);
  assert.match(EARLY_ACCESS_BLACKLIST_TABLE_SQL, /PRIMARY KEY \(steam_id, appid\)/);
  assert.match(EARLY_ACCESS_BLACKLIST_TABLE_SQL, /ON DELETE CASCADE/);
});

test("a manual date yields to the real release once the game left Early Access", async () => {
  const { realReleaseDateFor } = await import("../lib/manual-release-dates-core.ts");
  const leftEa = { earlyAccess: false, releaseTs: 1600353507, fullReleaseTs: 1788937200 };
  assert.equal(
    realReleaseDateFor(leftEa, 1788937200),
    new Date(1788937200 * 1000).toISOString().slice(0, 10)
  );
  assert.equal(
    realReleaseDateFor({ earlyAccess: false, releaseTs: 1600353507 }, 1600353507),
    new Date(1600353507 * 1000).toISOString().slice(0, 10)
  );
  // Real release still in the future: the manual date holds until the moment passes.
  assert.equal(realReleaseDateFor({ earlyAccess: false, releaseTs: 2000000000 }, 1600353507), undefined);
  // Still in Early Access: the user's own estimate stays in place.
  assert.equal(realReleaseDateFor({ earlyAccess: true, releaseTs: 1600353507 }, 2000000000), undefined);
  assert.equal(realReleaseDateFor(undefined), undefined);
});