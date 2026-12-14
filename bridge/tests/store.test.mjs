import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { openStore } from "../lib/store.mjs";

let dir;
let store;
let clock;

function hash(value) {
  return createHash("sha256").update(value).digest("hex");
}

before(() => {
  dir = mkdtempSync(path.join(tmpdir(), "bridge-store-test-"));
  clock = { value: 1_000_000 };
  store = openStore(path.join(dir, "bridge.sqlite"), { now: () => clock.value });
});

after(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("bridge store", () => {
  it("upserts and reads feeds by token hash", () => {
    const tokenHash = hash("token-a");
    store.upsertFeed(tokenHash, "BEGIN:VCALENDAR\r\nEND:VCALENDAR", 123, clock.value);
    clock.value += 1000;
    store.upsertFeed(tokenHash, "BEGIN:VCALENDAR\r\nv2\r\nEND:VCALENDAR", 456, clock.value);

    const feed = store.getFeed(tokenHash);
    assert.equal(feed.ics, "BEGIN:VCALENDAR\r\nv2\r\nEND:VCALENDAR");
    assert.equal(feed.generated_at, 456);
    assert.equal(feed.updated_at, clock.value);
  });

  it("returns undefined for unknown tokens", () => {
    assert.equal(store.getFeed(hash("missing")), undefined);
  });

  it("stores null generated_at when omitted", () => {
    store.upsertFeed(hash("token-no-date"), "BEGIN:VCALENDAR\r\nEND:VCALENDAR", null, clock.value);
    assert.equal(store.getFeed(hash("token-no-date")).generated_at, null);
  });

  it("deletes feeds and reports whether anything was removed", () => {
    const tokenHash = hash("token-delete");
    store.upsertFeed(tokenHash, "BEGIN:VCALENDAR\r\nEND:VCALENDAR", null, clock.value);
    assert.equal(store.deleteFeed(tokenHash), true);
    assert.equal(store.deleteFeed(tokenHash), false);
    assert.equal(store.getFeed(tokenHash), undefined);
  });

  it("purges feeds older than the ttl", () => {
    const now = clock.value;
    store.upsertFeed(hash("old-feed"), "BEGIN:VCALENDAR\r\nEND:VCALENDAR", null, now - 90 * 86_400_000);
    store.upsertFeed(hash("fresh-feed"), "BEGIN:VCALENDAR\r\nEND:VCALENDAR", null, now);
    const removed = store.purgeExpired(60 * 86_400_000, now);
    assert.equal(removed, 1);
    assert.equal(store.getFeed(hash("old-feed")), undefined);
    assert.ok(store.getFeed(hash("fresh-feed")));
    store.deleteFeed(hash("fresh-feed"));
  });

  it("keeps feeds fetched recently even when the last ingest is older than the ttl", () => {
    const now = clock.value;
    const stale = now - 90 * 86_400_000;

    store.upsertFeed(hash("read-stale"), "BEGIN:VCALENDAR\r\nEND:VCALENDAR", null, stale);
    store.markFeedFetched(hash("read-stale"), now - 3_600_000);

    store.upsertFeed(hash("google-stale"), "BEGIN:VCALENDAR\r\nEND:VCALENDAR", null, stale);
    store.markGoogleFeedFetched(hash("google-stale"), now - 3_600_000);

    store.upsertFeed(hash("dead-stale"), "BEGIN:VCALENDAR\r\nEND:VCALENDAR", null, stale);

    const removed = store.purgeExpired(60 * 86_400_000, now);
    assert.equal(removed, 1);
    assert.ok(store.getFeed(hash("read-stale")));
    assert.ok(store.getFeed(hash("google-stale")));
    assert.equal(store.getFeed(hash("dead-stale")), undefined);
    store.deleteFeed(hash("read-stale"));
    store.deleteFeed(hash("google-stale"));
  });

  it("counts feeds and tracks the latest ingest time", () => {
    const countBefore = store.countFeeds();
    const stamp = clock.value + 10_000;
    clock.value = stamp;
    store.upsertFeed(hash("counted"), "BEGIN:VCALENDAR\r\nEND:VCALENDAR", null, stamp);
    assert.equal(store.countFeeds(), countBefore + 1);
    assert.equal(store.lastIngestAt(), stamp);
    store.deleteFeed(hash("counted"));
    assert.equal(store.countFeeds(), countBefore);
  });

  it("tracks feed fetch timestamps separately for any client and Google", () => {
    const tokenHash = hash("token-fetch-stats");
    store.upsertFeed(tokenHash, "BEGIN:VCALENDAR\r\nEND:VCALENDAR", null, clock.value);

    const initial = store.getFeedStats(tokenHash);
    assert.equal(initial.last_fetched_at, null);
    assert.equal(initial.last_google_fetched_at, null);
    assert.equal(initial.updated_at, clock.value);
    assert.equal(initial.generated_at, null);

    clock.value += 500;
    store.markFeedFetched(tokenHash, clock.value);
    assert.equal(store.getFeedStats(tokenHash).last_fetched_at, clock.value);
    assert.equal(store.getFeedStats(tokenHash).last_google_fetched_at, null);

    clock.value += 500;
    store.markGoogleFeedFetched(tokenHash, clock.value);
    const stats = store.getFeedStats(tokenHash);
    assert.equal(stats.last_fetched_at, clock.value - 500);
    assert.equal(stats.last_google_fetched_at, clock.value);

    assert.equal(store.getFeedStats(hash("no-such-feed")), undefined);
    store.deleteFeed(tokenHash);
  });

  it("keeps fetch timestamps when a feed is re-ingested", () => {
    const tokenHash = hash("token-reingest");
    store.upsertFeed(tokenHash, "BEGIN:VCALENDAR\r\nEND:VCALENDAR", null, clock.value);
    store.markGoogleFeedFetched(tokenHash, clock.value);
    clock.value += 1000;
    store.upsertFeed(tokenHash, "BEGIN:VCALENDAR\r\nv2\r\nEND:VCALENDAR", null, clock.value);
    assert.equal(store.getFeedStats(tokenHash).last_google_fetched_at, clock.value - 1000);
    assert.equal(store.getFeed(tokenHash).updated_at, clock.value);
    store.deleteFeed(tokenHash);
  });

  it("migrates legacy feeds tables by adding fetch columns", () => {
    const legacyPath = path.join(dir, "legacy.sqlite");
    const legacy = new DatabaseSync(legacyPath);
    legacy.exec(`CREATE TABLE feeds (
      token_hash TEXT PRIMARY KEY,
      ics TEXT NOT NULL,
      generated_at INTEGER,
      updated_at INTEGER NOT NULL
    )`);
    legacy
      .prepare("INSERT INTO feeds (token_hash, ics, generated_at, updated_at) VALUES (?, ?, ?, ?)")
      .run(hash("legacy-token"), "BEGIN:VCALENDAR\r\nEND:VCALENDAR", null, 42);
    legacy.close();

    const migrated = openStore(legacyPath, { now: () => clock.value });
    const feed = migrated.getFeed(hash("legacy-token"));
    assert.equal(feed.ics, "BEGIN:VCALENDAR\r\nEND:VCALENDAR");
    assert.equal(feed.last_fetched_at, null);
    assert.equal(feed.last_google_fetched_at, null);
    migrated.markFeedFetched(hash("legacy-token"), 77);
    assert.equal(migrated.getFeedStats(hash("legacy-token")).last_fetched_at, 77);
    migrated.close();
  });
});