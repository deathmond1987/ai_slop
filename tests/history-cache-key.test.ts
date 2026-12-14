import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";

register(new URL("./ts-extension-resolver.mjs", import.meta.url).href, import.meta.url);

test("N-02: history cache is keyed per steamId, so a shared API key cannot leak another account's history", async () => {
  const tempDir = mkdtempSync(path.join(os.tmpdir(), "steam-calendar-history-cache-"));
  const originalFetch = globalThis.fetch;
  const originalDbSqlitePath = process.env.DB_SQLITE_PATH;

  process.env.DB_SQLITE_PATH = path.join(tempDir, "cache.sqlite");

  const ownedBySteamId: Record<
    string,
    { appid: number; name: string; playtime_forever: number }[]
  > = {
    "76561198000000001": [{ appid: 730, name: "Account A Game", playtime_forever: 100 }],
    "76561198000000002": [{ appid: 440, name: "Account B Game", playtime_forever: 200 }],
  };

  globalThis.fetch = async (input: RequestInfo | URL) => {
    const url = new URL(String(input));

    if (url.pathname.includes("IPlayerService/GetOwnedGames")) {
      const steamid = url.searchParams.get("steamid") ?? "";
      return Response.json({ response: { games: ownedBySteamId[steamid] ?? [] } });
    }

    if (url.pathname.includes("IStoreBrowseService/GetItems")) {
      return Response.json({ response: { store_items: [] } });
    }

    return new Response("not mocked", { status: 404 });
  };

  try {
    const { getHistory } = await import("../lib/history.ts");

    const sharedApiKey = "shared-api-key";
    const sessionA = { steamId: "76561198000000001", apiKey: sharedApiKey, storeCc: "ru" };
    const sessionB = { steamId: "76561198000000002", apiKey: sharedApiKey, storeCc: "ru" };

    const first = await getHistory(sessionA);
    assert.equal(first.ready, true);
    assert.deepEqual(
      first.games.map((game) => game.appid),
      [730]
    );

    const second = await getHistory(sessionB);
    assert.equal(second.ready, true);
    assert.deepEqual(
      second.games.map((game) => game.appid),
      [440],
      "account B must see its own history, not the cached history of account A sharing the API key"
    );
  } finally {
    globalThis.fetch = originalFetch;
    process.env.DB_SQLITE_PATH = originalDbSqlitePath;
    rmSync(tempDir, { recursive: true, force: true });
  }
});