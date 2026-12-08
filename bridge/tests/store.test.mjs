import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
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
});