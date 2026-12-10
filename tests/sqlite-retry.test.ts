import test, { after } from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { register } from "node:module";

register(new URL("./ts-extension-resolver.mjs", import.meta.url).href, import.meta.url);

// A regular file blocks directory creation, so opening the database under it
// fails the same way a late-mounted or unwritable volume would.
const tempDir = mkdtempSync(path.join(os.tmpdir(), "steam-calendar-sqlite-retry-"));
const blocker = path.join(tempDir, "blocker");
writeFileSync(blocker, "blocks directory creation");
process.env.DB_SQLITE_PATH = path.join(blocker, "steam-calendar.sqlite");

after(() => {
  rmSync(tempDir, { recursive: true, force: true });
});

const { getDb, dbRetryDelayMs } = await import("../lib/sqlite.ts");

test("the database retry backoff grows exponentially and caps", () => {
  assert.equal(dbRetryDelayMs(0), 5_000);
  assert.equal(dbRetryDelayMs(1), 5_000);
  assert.equal(dbRetryDelayMs(2), 10_000);
  assert.equal(dbRetryDelayMs(3), 20_000);
  assert.equal(dbRetryDelayMs(50), 300_000);
});

test("getDb retries a transient open failure instead of latching unavailable", async () => {
  assert.equal(await getDb(), undefined);
  assert.equal(await getDb(), undefined);

  rmSync(blocker);
  const realNow = Date.now;
  Date.now = () => realNow() + 6_000;
  try {
    const db = await getDb();
    assert.ok(db, "the database should reopen once the path is writable again");
    assert.equal(await getDb(), db);
  } finally {
    Date.now = realNow;
  }
});

test("the health endpoint reflects database availability", () => {
  const route = readFileSync(new URL("../app/api/health/route.ts", import.meta.url), "utf8");
  assert.match(route, /getDb/);
  assert.match(route, /503/);
});