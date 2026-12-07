import test, { after } from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { register } from "node:module";
import { DatabaseSync } from "node:sqlite";

register(new URL("./ts-extension-resolver.mjs", import.meta.url).href, import.meta.url);

const tempDir = mkdtempSync(path.join(os.tmpdir(), "steam-calendar-sqlite-migration-"));
const dbPath = path.join(tempDir, "legacy.sqlite");

after(() => {
  rmSync(tempDir, { recursive: true, force: true });
});

const steamId = "76561197960287930";

// Seed a database with the pre-refactor schema: user_settings carrying the
// experimental_early_access column plus the four legacy Early Access tables.
{
  const seed = new DatabaseSync(dbPath);
  seed.exec(`
    CREATE TABLE users (
      steam_id TEXT PRIMARY KEY,
      display_name TEXT,
      avatar TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE user_settings (
      steam_id TEXT PRIMARY KEY REFERENCES users(steam_id) ON DELETE CASCADE,
      steam_api_key_cipher TEXT,
      rawg_api_key_cipher TEXT,
      store_cc TEXT,
      calendar_view TEXT,
      lang TEXT,
      experimental_early_access INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE early_access_appids (
      appid INTEGER NOT NULL,
      store_cc TEXT NOT NULL,
      checked_at INTEGER NOT NULL,
      PRIMARY KEY (appid, store_cc)
    );
    CREATE TABLE early_access_experimental_appids (
      steam_id TEXT NOT NULL,
      store_cc TEXT NOT NULL,
      appid INTEGER NOT NULL,
      checked_at INTEGER NOT NULL,
      PRIMARY KEY (steam_id, store_cc, appid)
    );
    CREATE TABLE early_access_catalog_state (
      store_cc TEXT PRIMARY KEY,
      indexed_count INTEGER NOT NULL,
      total_known INTEGER,
      pages_fetched INTEGER NOT NULL,
      complete INTEGER NOT NULL DEFAULT 0,
      checked_at INTEGER NOT NULL
    );
    CREATE TABLE early_access_negative_appids (
      appid INTEGER NOT NULL,
      store_cc TEXT NOT NULL,
      checked_at INTEGER NOT NULL,
      PRIMARY KEY (appid, store_cc)
    );
    CREATE TABLE early_access_blacklist (
      steam_id TEXT NOT NULL,
      appid INTEGER NOT NULL,
      name TEXT NOT NULL,
      header_image TEXT,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (steam_id, appid)
    );
    INSERT INTO users (steam_id, created_at, updated_at) VALUES ('${steamId}', 1, 1);
    INSERT INTO user_settings (steam_id, store_cc, experimental_early_access, updated_at)
      VALUES ('${steamId}', 'de', 1, 2);
    INSERT INTO early_access_appids (appid, store_cc, checked_at) VALUES (11, 'us', 3);
    INSERT INTO early_access_experimental_appids (steam_id, store_cc, appid, checked_at)
      VALUES ('${steamId}', 'us', 22, 4);
    INSERT INTO early_access_catalog_state (store_cc, indexed_count, total_known, pages_fetched, complete, checked_at)
      VALUES ('us', 5, 6, 7, 1, 8);
    INSERT INTO early_access_negative_appids (appid, store_cc, checked_at) VALUES (33, 'us', 9);
    INSERT INTO early_access_blacklist (steam_id, appid, name, created_at) VALUES ('${steamId}', 44, 'Hidden', 10);
  `);
  seed.close();
}

process.env.DB_SQLITE_PATH = dbPath;

const { getDb, getStatementRow } = await import("../lib/sqlite.ts");

test("opening a legacy database drops retired Early Access tables and settings column", async () => {
  const db = await getDb();
  assert.ok(db, "database should open");

  const tables = (
    db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]
  ).map((row) => row.name);
  for (const legacy of [
    "early_access_appids",
    "early_access_experimental_appids",
    "early_access_catalog_state",
    "early_access_negative_appids",
  ]) {
    assert.ok(!tables.includes(legacy), `${legacy} should be dropped`);
  }
  assert.ok(tables.includes("early_access_blacklist"));
  assert.ok(tables.includes("manual_release_dates"));

  const columns = db.prepare("PRAGMA table_info(user_settings)").all() as { name: string }[];
  assert.ok(
    !columns.some((column) => column.name === "experimental_early_access"),
    "experimental_early_access column should be dropped"
  );
  assert.ok(columns.some((column) => column.name === "store_cc"));

  const row = (await getStatementRow(
    "SELECT steam_id, store_cc FROM user_settings WHERE steam_id = ?",
    steamId
  )) as { steam_id: string; store_cc: string } | undefined;
  assert.ok(row, "existing user_settings row should survive the migration");
  assert.equal(row.store_cc, "de");

  const blacklist = (await getStatementRow(
    "SELECT appid, name FROM early_access_blacklist WHERE steam_id = ?",
    steamId
  )) as { appid: number; name: string } | undefined;
  assert.equal(blacklist?.appid, 44);
  assert.equal(blacklist?.name, "Hidden");
});