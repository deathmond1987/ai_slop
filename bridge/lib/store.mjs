import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS feeds (
  token_hash TEXT PRIMARY KEY,
  ics TEXT NOT NULL,
  generated_at INTEGER,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS feeds_updated_at_idx ON feeds (updated_at);
`;

export function openStore(dbPath, options = {}) {
  const now = options.now ?? (() => Date.now());
  const dir = path.dirname(dbPath);
  if (dir) mkdirSync(dir, { recursive: true });

  const db = new DatabaseSync(dbPath);
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA synchronous = NORMAL");
  db.exec(SCHEMA);

  const upsertFeed = db.prepare(`INSERT INTO feeds (token_hash, ics, generated_at, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(token_hash) DO UPDATE SET
      ics = excluded.ics,
      generated_at = excluded.generated_at,
      updated_at = excluded.updated_at`);
  const getFeed = db.prepare(
    "SELECT ics, generated_at, updated_at FROM feeds WHERE token_hash = ?"
  );
  const deleteFeedByHash = db.prepare("DELETE FROM feeds WHERE token_hash = ?");
  const purgeExpired = db.prepare("DELETE FROM feeds WHERE updated_at < ?");
  const countFeeds = db.prepare("SELECT COUNT(*) AS count FROM feeds");
  const latestUpdate = db.prepare("SELECT MAX(updated_at) AS updated_at FROM feeds");

  return {
    upsertFeed(tokenHash, ics, generatedAt, at = now()) {
      upsertFeed.run(tokenHash, ics, generatedAt ?? null, at);
    },
    getFeed(tokenHash) {
      return getFeed.get(tokenHash) ?? undefined;
    },
    deleteFeed(tokenHash) {
      return deleteFeedByHash.run(tokenHash).changes > 0;
    },
    purgeExpired(ttlMs, at = now()) {
      return purgeExpired.run(at - ttlMs).changes;
    },
    countFeeds() {
      return countFeeds.get().count;
    },
    lastIngestAt() {
      const row = latestUpdate.get();
      return row?.updated_at ?? null;
    },
    close() {
      db.close();
    },
  };
}