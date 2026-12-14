import test, { after } from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { register } from "node:module";

register(new URL("./ts-extension-resolver.mjs", import.meta.url).href, import.meta.url);

const tempDir = mkdtempSync(path.join(os.tmpdir(), "steam-calendar-feed-token-"));
process.env.DB_SQLITE_PATH = path.join(tempDir, "feed-token.sqlite");
process.env.DB_ENCRYPTION_KEY = "0123456789abcdef".repeat(4);

const {
  createCalendarFeedToken,
  getCalendarFeedToken,
  createHomepageApiToken,
  getHomepageApiToken,
} = await import("../lib/auth-store.ts");
const { runStatement } = await import("../lib/sqlite.ts");

after(() => {
  rmSync(tempDir, { recursive: true, force: true });
});

test("N-12: a failed feed-token re-insert rolls back and keeps the old token alive", async () => {
  const steamId = "10000000000000012";
  const first = await createCalendarFeedToken(steamId);
  assert.ok(first);

  const triggered = await runStatement(
    "CREATE TRIGGER fail_feed_insert BEFORE INSERT ON calendar_feeds BEGIN SELECT RAISE(ABORT, 'disk full'); END;"
  );
  assert.ok(triggered);
  try {
    const second = await createCalendarFeedToken(steamId);
    assert.equal(second, undefined);
    const survived = await getCalendarFeedToken(steamId);
    assert.equal(survived, first);
  } finally {
    await runStatement("DROP TRIGGER fail_feed_insert;");
  }
});

test("N-12: a failed homepage-token re-insert rolls back and keeps the old token alive", async () => {
  const steamId = "10000000000000013";
  const first = await createHomepageApiToken(steamId);
  assert.ok(first);

  const triggered = await runStatement(
    "CREATE TRIGGER fail_hp_insert BEFORE INSERT ON homepage_api_tokens BEGIN SELECT RAISE(ABORT, 'disk full'); END;"
  );
  assert.ok(triggered);
  try {
    const second = await createHomepageApiToken(steamId);
    assert.equal(second, undefined);
    const survived = await getHomepageApiToken(steamId);
    assert.equal(survived, first);
  } finally {
    await runStatement("DROP TRIGGER fail_hp_insert;");
  }
});