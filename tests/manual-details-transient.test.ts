import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";
import { resetSteamStoreRateLimitState } from "../lib/steam-rate-limit.ts";

register(new URL("./ts-extension-resolver.mjs", import.meta.url).href, import.meta.url);

const originalEnvNames = [
  "DB_SQLITE_PATH",
  "STEAM_APPDETAILS_MIN_INTERVAL_MS",
  "STEAM_STORE_RATE_LIMIT_MAX_REQUESTS",
] as const;

function setupTempEnv(tempDir: string): Record<(typeof originalEnvNames)[number], string | undefined> {
  const originals = {} as Record<(typeof originalEnvNames)[number], string | undefined>;
  for (const name of originalEnvNames) {
    originals[name] = process.env[name];
  }
  process.env.DB_SQLITE_PATH = path.join(tempDir, "cache.sqlite");
  process.env.STEAM_APPDETAILS_MIN_INTERVAL_MS = "0";
  process.env.STEAM_STORE_RATE_LIMIT_MAX_REQUESTS = "0";
  resetSteamStoreRateLimitState();
  return originals;
}

function restoreEnv(originals: Record<(typeof originalEnvNames)[number], string | undefined>): void {
  for (const name of originalEnvNames) {
    if (originals[name] === undefined) {
      delete process.env[name];
    } else {
      process.env[name] = originals[name];
    }
  }
  resetSteamStoreRateLimitState();
}

test("N-06: a transient appdetails failure is not pinned in the manualDetails cache", async () => {
  const tempDir = mkdtempSync(path.join(os.tmpdir(), "steam-calendar-manual-details-"));
  const originalFetch = globalThis.fetch;
  const originals = setupTempEnv(tempDir);

  const steamId = "10000000000000002";
  const appid = 400;
  const manualDetailsKey = `manualDetails:v1:${steamId}:${appid}`;
  const session = { steamId, storeCc: "de" };
  const mergedGames = [
    {
      appid,
      name: "Manual EA Game",
      sources: [],
      releaseDate: "2026-07-01",
      dateSource: "manual" as const,
      steamUrl: `https://store.steampowered.com/app/${appid}/`,
    },
  ];

  let appdetailsCalls = 0;
  globalThis.fetch = async (input: RequestInfo | URL) => {
    const url = new URL(String(input));

    if (url.pathname.includes("/api/appdetails")) {
      appdetailsCalls += 1;
      if (appdetailsCalls === 1) {
        return new Response("rate limited", { status: 429 });
      }
      return Response.json({
        [String(appid)]: {
          success: true,
          data: {
            name: "Manual EA Game",
            type: "game",
            genres: [{ description: "Action" }],
            release_date: { date: "2026-07-01", coming_soon: false },
          },
        },
      });
    }

    return new Response("not mocked", { status: 404 });
  };

  try {
    const { cacheGet } = await import("../lib/cache-store.ts");
    const { enrichManualOnlyGames } = await import("../lib/manual-game-details.ts");

    const first = await enrichManualOnlyGames(session, [], mergedGames);
    assert.equal(
      first[0],
      mergedGames[0],
      "a transient failure must leave the manual card untouched"
    );
    assert.equal(
      await cacheGet(manualDetailsKey),
      undefined,
      "a transient appdetails failure must not be pinned as null in the manualDetails cache"
    );

    const second = await enrichManualOnlyGames(session, [], mergedGames);
    assert.equal(
      second[0].steamType,
      "game",
      "the next render must self-heal once appdetails succeeds"
    );
    assert.ok(await cacheGet(manualDetailsKey), "the successful details must be cached");
  } finally {
    globalThis.fetch = originalFetch;
    restoreEnv(originals);
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("N-06: a successful appdetails retry invalidates the manualDetails cache", async () => {
  const tempDir = mkdtempSync(path.join(os.tmpdir(), "steam-calendar-manual-retry-"));
  const originalFetch = globalThis.fetch;
  const originals = setupTempEnv(tempDir);

  const steamId = "10000000000000003";
  const appid = 440;
  const manualDetailsKey = `manualDetails:v1:${steamId}:${appid}`;
  const upcomingKey = `upcoming:v8:${steamId}:dummy`;
  const wishlistKey = `wishlist:v3:${steamId}:dummy`;

  globalThis.fetch = async (input: RequestInfo | URL) => {
    const url = new URL(String(input));

    if (url.pathname.includes("/api/appdetails")) {
      return Response.json({
        [String(appid)]: {
          success: true,
          data: {
            name: "Retried Game",
            type: "game",
          },
        },
      });
    }

    return new Response("not mocked", { status: 404 });
  };

  try {
    const { cacheGet, cacheSet } = await import("../lib/cache-store.ts");
    await cacheSet(manualDetailsKey, null, 24 * 60 * 60 * 1000);
    await cacheSet(upcomingKey, { v: 1 }, 10 * 60 * 1000);
    await cacheSet(wishlistKey, { v: 1 }, 10 * 60 * 1000);

    await import("../lib/steam.ts");
    const { enqueueAppDetailsRetry, processAppDetailsRetries } = await import(
      "../lib/app-details-retry.ts"
    );

    assert.equal(
      enqueueAppDetailsRetry({ appid, steamId, storeCc: "de" }),
      true,
      "the retry request must be accepted into the queue"
    );
    const handled = await processAppDetailsRetries(Date.now() + 60_000);
    assert.equal(handled, 1);

    assert.equal(
      await cacheGet(manualDetailsKey),
      undefined,
      "a successful retry must invalidate the pinned manualDetails entry"
    );
    assert.equal(await cacheGet(upcomingKey), undefined);
    assert.equal(await cacheGet(wishlistKey), undefined);
  } finally {
    globalThis.fetch = originalFetch;
    restoreEnv(originals);
    rmSync(tempDir, { recursive: true, force: true });
  }
});