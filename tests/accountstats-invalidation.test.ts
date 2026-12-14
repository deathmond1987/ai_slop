import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { mkdtempSync } from "node:fs";
import { register } from "node:module";

register(new URL("./ts-extension-resolver.mjs", import.meta.url).href, import.meta.url);

process.env.DB_SQLITE_PATH = path.join(mkdtempSync(path.join(os.tmpdir(), "accountstats-inval-")), "db.sqlite");

const { cacheSet, cacheGet } = await import("../lib/cache-store.ts");
const { runStatement } = await import("../lib/sqlite.ts");
const { addEarlyAccessBlacklist, removeEarlyAccessBlacklist } = await import("../lib/early-access-blacklist.ts");
const { setManualReleaseDate, removeManualReleaseDate } = await import("../lib/manual-release-dates.ts");

const SID = "76561198000000001";
const KEY = `accountstats:v1:${SID}:hashcc:US`;
const OTHER = "accountstats:v1:76561198000000002:hashcc:US";

async function seed(): Promise<void> {
  await runStatement(
    "INSERT OR IGNORE INTO users (steam_id, created_at, updated_at) VALUES (?, ?, ?)",
    SID,
    1,
    1
  );
  await cacheSet(KEY, { ownedCount: 42 }, 60_000);
  await cacheSet(OTHER, { ownedCount: 7 }, 60_000);
}

test("N-15: adding a blacklist entry invalidates account stats", async () => {
  await seed();
  assert.equal(await addEarlyAccessBlacklist(SID, { appid: 440 }), true);
  assert.equal(await cacheGet(KEY), undefined);
  assert.ok(await cacheGet(OTHER));
});

test("N-15: removing a blacklist entry invalidates account stats", async () => {
  await seed();
  assert.equal(await removeEarlyAccessBlacklist(SID, [440]), 1);
  assert.equal(await cacheGet(KEY), undefined);
});

test("N-15: setting a manual date invalidates account stats", async () => {
  await seed();
  assert.equal(await setManualReleaseDate(SID, { appid: 440, releaseDate: "2026-06-01" }), true);
  assert.equal(await cacheGet(KEY), undefined);
});

test("N-15: removing a manual date invalidates account stats", async () => {
  await seed();
  assert.equal(await removeManualReleaseDate(SID, 440), true);
  assert.equal(await cacheGet(KEY), undefined);
});