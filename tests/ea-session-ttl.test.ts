import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { register } from "node:module";

register(new URL("./ts-extension-resolver.mjs", import.meta.url).href, import.meta.url);

const tempDir = mkdtempSync(path.join(os.tmpdir(), "ea-session-ttl-"));
process.env.DB_SQLITE_PATH = path.join(tempDir, "ea-session.sqlite");

const { getEarlyAccessSessionResult } = await import("../lib/early-access.ts");
const { getDb } = await import("../lib/sqlite.ts");
const {
  EARLY_ACCESS_NEGATIVE_TTL_MS,
  earlyAccessOwnedCachePrefix,
} = await import("../lib/early-access-core.ts");

test.after(() => {
  rmSync(tempDir, { recursive: true, force: true });
});

async function sessionTtlMs(steamId: string): Promise<number> {
  const db = await getDb();
  assert.ok(db);
  const rows = db
    .prepare("SELECT expires_at FROM cache_entries WHERE key LIKE ?")
    .all(`%${earlyAccessOwnedCachePrefix(steamId)}:%`) as { expires_at: number | bigint }[];
  assert.equal(rows.length, 1);
  return Number(rows[0].expires_at) - Date.now();
}

test("N-16: a returned steam_api session result is cached with the negative TTL", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("boom", { status: 500 });
  try {
    const result = await getEarlyAccessSessionResult({
      steamId: "76561198000000001",
      apiKey: "test-api-key",
    });
    assert.equal(result.ready, false);
    assert.equal(result.reason, "steam_api");
    const ttl = await sessionTtlMs("76561198000000001");
    assert.ok(
      ttl > 0 && ttl <= EARLY_ACCESS_NEGATIVE_TTL_MS + 5_000,
      `expected negative TTL (~60s), got ${ttl}ms`
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("N-16: a ready session result keeps the full owned TTL", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input: RequestInfo | URL) => {
    if (String(input).includes("GetOwnedGames")) {
      return Response.json({ response: { games: [] } });
    }
    return new Response("boom", { status: 500 });
  };
  try {
    const result = await getEarlyAccessSessionResult({
      steamId: "76561198000000002",
      apiKey: "test-api-key",
    });
    assert.equal(result.ready, true);
    const ttl = await sessionTtlMs("76561198000000002");
    assert.ok(ttl > 590_000 && ttl <= 605_000, `expected owned TTL (~10min), got ${ttl}ms`);
  } finally {
    globalThis.fetch = originalFetch;
  }
});