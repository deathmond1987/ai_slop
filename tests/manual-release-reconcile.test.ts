import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";

register(new URL("./ts-extension-resolver.mjs", import.meta.url).href, import.meta.url);

const fullReleaseTs = Math.floor(Date.parse("2026-06-03T12:00:00Z") / 1000);

async function seedEntry(
  steamId: string,
  appid: number,
  cacheSet: (key: string, value: unknown, ttlMs: number) => Promise<void>,
  setManualReleaseDate: (
    steamId: string,
    entry: { appid: number; releaseDate: string; releaseTime?: string | null; name?: string }
  ) => Promise<boolean>
): Promise<void> {
  const { runStatement } = await import("../lib/sqlite.ts");
  const seededUser = await runStatement(
    "INSERT INTO users (steam_id, created_at, updated_at) VALUES (?, ?, ?)",
    steamId,
    Date.now(),
    Date.now()
  );
  assert.equal(seededUser, true, "the users row must exist for the foreign key");
  const seeded = await setManualReleaseDate(steamId, {
    appid,
    releaseDate: "2026-06-01",
    releaseTime: "20:00",
    name: "Manual EA Game",
  });
  assert.equal(seeded, true);
  await cacheSet(
    `earlyaccess:getitems:v3:de:${appid}`,
    { appid, earlyAccess: false, fullReleaseTs },
    24 * 60 * 60 * 1000
  );
}

test("N-07: a reconciled manual entry no longer carries the stale releaseTime", async () => {
  const tempDir = mkdtempSync(path.join(os.tmpdir(), "steam-calendar-reconcile-"));
  const originalFetch = globalThis.fetch;
  const originalDbSqlitePath = process.env.DB_SQLITE_PATH;
  process.env.DB_SQLITE_PATH = path.join(tempDir, "manual.sqlite");
  globalThis.fetch = async () => new Response("not mocked", { status: 404 });

  try {
    const { cacheSet } = await import("../lib/cache-store.ts");
    const {
      listManualReleaseDates,
      reconcileManualReleaseDates,
      setManualReleaseDate,
    } = await import("../lib/manual-release-dates.ts");

    const steamId = "10000000000000004";
    const appid = 500;
    await seedEntry(steamId, appid, cacheSet, setManualReleaseDate);

    const result = await reconcileManualReleaseDates(steamId, "de");

    assert.equal(result.length, 1);
    assert.equal(result[0].releaseDate, "2026-06-03");
    assert.equal(
      result[0].releaseTime,
      undefined,
      "the reconciled entry must not carry the stale manual time into this render pass"
    );

    const persisted = await listManualReleaseDates(steamId);
    assert.equal(persisted[0].releaseDate, "2026-06-03");
    assert.equal(persisted[0].releaseTime, undefined);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalDbSqlitePath === undefined) {
      delete process.env.DB_SQLITE_PATH;
    } else {
      process.env.DB_SQLITE_PATH = originalDbSqlitePath;
    }
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("N-07: when the persist fails, the original manual entry is returned unchanged", async () => {
  const tempDir = mkdtempSync(path.join(os.tmpdir(), "steam-calendar-reconcile-fail-"));
  const originalFetch = globalThis.fetch;
  const originalDbSqlitePath = process.env.DB_SQLITE_PATH;
  process.env.DB_SQLITE_PATH = path.join(tempDir, "manual.sqlite");
  globalThis.fetch = async () => new Response("not mocked", { status: 404 });

  try {
    const { cacheSet } = await import("../lib/cache-store.ts");
    const { runStatement } = await import("../lib/sqlite.ts");
    const {
      listManualReleaseDates,
      reconcileManualReleaseDates,
      setManualReleaseDate,
    } = await import("../lib/manual-release-dates.ts");

    const steamId = "10000000000000005";
    const appid = 501;
    await seedEntry(steamId, appid, cacheSet, setManualReleaseDate);

    const created = await runStatement(
      "CREATE TRIGGER manual_release_dates_fail_update BEFORE UPDATE ON manual_release_dates BEGIN SELECT RAISE(ABORT, 'N-07 test'); END;"
    );
    assert.equal(created, true, "the trigger must be created to simulate a failed persist");

    const result = await reconcileManualReleaseDates(steamId, "de");

    assert.equal(result.length, 1);
    assert.equal(
      result[0].releaseDate,
      "2026-06-01",
      "a failed persist must not report the new date to the UI"
    );
    assert.equal(result[0].releaseTime, "20:00");

    const persisted = await listManualReleaseDates(steamId);
    assert.equal(persisted[0].releaseDate, "2026-06-01");
    assert.equal(persisted[0].releaseTime, "20:00");
  } finally {
    globalThis.fetch = originalFetch;
    if (originalDbSqlitePath === undefined) {
      delete process.env.DB_SQLITE_PATH;
    } else {
      process.env.DB_SQLITE_PATH = originalDbSqlitePath;
    }
    rmSync(tempDir, { recursive: true, force: true });
  }
});