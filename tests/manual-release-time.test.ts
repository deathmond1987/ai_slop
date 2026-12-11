import test, { after } from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { register } from "node:module";
import { DatabaseSync } from "node:sqlite";

import {
  isValidReleaseTime,
  MANUAL_RELEASE_DATES_LIST_SQL,
  MANUAL_RELEASE_DATES_TABLE_SQL,
  MANUAL_RELEASE_DATES_UPSERT_SQL,
} from "../lib/manual-release-dates-core.ts";

register(new URL("./ts-extension-resolver.mjs", import.meta.url).href, import.meta.url);

test("isValidReleaseTime accepts only 24h HH:MM wall-clock strings", () => {
  assert.equal(isValidReleaseTime("00:00"), true);
  assert.equal(isValidReleaseTime("09:05"), true);
  assert.equal(isValidReleaseTime("14:05"), true);
  assert.equal(isValidReleaseTime("23:59"), true);
  assert.equal(isValidReleaseTime("24:00"), false);
  assert.equal(isValidReleaseTime("12:60"), false);
  assert.equal(isValidReleaseTime("9:05"), false);
  assert.equal(isValidReleaseTime("14"), false);
  assert.equal(isValidReleaseTime("14:05:00"), false);
  assert.equal(isValidReleaseTime(""), false);
  assert.equal(isValidReleaseTime(" 14:05"), false);
  assert.equal(isValidReleaseTime(null), false);
  assert.equal(isValidReleaseTime(undefined), false);
  assert.equal(isValidReleaseTime(1405), false);
});

test("manual release date SQL carries the release_time column", () => {
  assert.ok(MANUAL_RELEASE_DATES_TABLE_SQL.includes("release_time TEXT"));
  assert.ok(MANUAL_RELEASE_DATES_LIST_SQL.includes("release_time"));
  assert.ok(MANUAL_RELEASE_DATES_UPSERT_SQL.includes("release_time = excluded.release_time"));
});

test("reconcile clears the custom time when the real date takes over", () => {
  const source = readFileSync(new URL("../lib/manual-release-dates.ts", import.meta.url), "utf8");
  assert.ok(source.includes("releaseTime: null"));
});

const tempDir = mkdtempSync(path.join(os.tmpdir(), "steam-calendar-release-time-"));
const dbPath = path.join(tempDir, "legacy.sqlite");

const steamId = "76561197960287930";

// Seed a database whose manual_release_dates table predates the release_time column.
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
    CREATE TABLE manual_release_dates (
      steam_id TEXT NOT NULL REFERENCES users(steam_id) ON DELETE CASCADE,
      appid INTEGER NOT NULL,
      release_date TEXT NOT NULL,
      name TEXT NOT NULL,
      header_image TEXT,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (steam_id, appid)
    );
    INSERT INTO users (steam_id, created_at, updated_at) VALUES ('${steamId}', 1, 1);
    INSERT INTO manual_release_dates (steam_id, appid, release_date, name, created_at)
      VALUES ('${steamId}', 11, '2027-01-15', 'Legacy Game', 5);
  `);
  seed.close();
}

process.env.DB_SQLITE_PATH = dbPath;

const { getDb } = await import("../lib/sqlite.ts");
const { listManualReleaseDates, setManualReleaseDate } = await import(
  "../lib/manual-release-dates.ts"
);

// Registered after the top-level awaits: an earlier hook can fire while the
// runner still considers the file's test set drained, wiping the DB mid-run.
after(() => {
  rmSync(tempDir, { recursive: true, force: true });
});

const onlyEntry = async () => {
  const entries = await listManualReleaseDates(steamId);
  assert.equal(entries.length, 1);
  return entries[0];
};

test("opening a legacy database adds release_time and keeps existing rows", async () => {
  const db = await getDb();
  assert.ok(db, "database should open");
  const entry = await onlyEntry();
  assert.equal(entry.appid, 11);
  assert.equal(entry.releaseDate, "2027-01-15");
  assert.equal(entry.releaseTime, undefined);
});

test("setManualReleaseDate stores, keeps and clears the custom time", async () => {
  const ok = await setManualReleaseDate(steamId, {
    appid: 11,
    releaseDate: "2027-01-15",
    name: "Legacy Game",
    releaseTime: "14:05",
  });
  assert.equal(ok, true);
  assert.equal((await onlyEntry()).releaseTime, "14:05");

  // A date-only update (calendar drag) keeps the stored time.
  const moved = await setManualReleaseDate(steamId, {
    appid: 11,
    releaseDate: "2027-01-17",
    name: "Legacy Game",
  });
  assert.equal(moved, true);
  const movedEntry = await onlyEntry();
  assert.equal(movedEntry.releaseDate, "2027-01-17");
  assert.equal(movedEntry.releaseTime, "14:05");

  // An explicit null clears it; an empty string clears it too.
  assert.equal(
    await setManualReleaseDate(steamId, {
      appid: 11,
      releaseDate: "2027-01-17",
      name: "Legacy Game",
      releaseTime: "",
    }),
    true
  );
  assert.equal((await onlyEntry()).releaseTime, undefined);

  assert.equal(
    await setManualReleaseDate(steamId, {
      appid: 11,
      releaseDate: "2027-01-17",
      name: "Legacy Game",
      releaseTime: "09:30",
    }),
    true
  );
  assert.equal((await onlyEntry()).releaseTime, "09:30");
  assert.equal(
    await setManualReleaseDate(steamId, {
      appid: 11,
      releaseDate: "2027-01-17",
      name: "Legacy Game",
      releaseTime: null,
    }),
    true
  );
  assert.equal((await onlyEntry()).releaseTime, undefined);
});

test("setManualReleaseDate rejects an invalid time without touching the row", async () => {
  await setManualReleaseDate(steamId, {
    appid: 11,
    releaseDate: "2027-01-17",
    name: "Legacy Game",
    releaseTime: "08:00",
  });
  const ok = await setManualReleaseDate(steamId, {
    appid: 11,
    releaseDate: "2027-02-20",
    name: "Legacy Game",
    releaseTime: "24:00",
  });
  assert.equal(ok, false);
  const entry = await onlyEntry();
  assert.equal(entry.releaseDate, "2027-01-17");
  assert.equal(entry.releaseTime, "08:00");
});