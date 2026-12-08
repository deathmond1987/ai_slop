import { createServer } from "node:http";
import { readConfig } from "./lib/config.mjs";
import { createKeyMatcher } from "./lib/keys.mjs";
import { createHandler } from "./lib/handler.mjs";
import { createRateLimiter } from "./lib/ratelimit.mjs";
import { openStore } from "./lib/store.mjs";

const config = readConfig();
const store = openStore(config.dbPath);
const keyMatcher = createKeyMatcher(config.ingestKeysRaw);

if (keyMatcher.keyCount === 0) {
  console.warn("[bridge] BRIDGE_INGEST_KEYS is empty — every /ingest request will be rejected");
}

const feedLimiter = createRateLimiter({ maxRequests: config.feedRatePerMin });
const ingestLimiter = createRateLimiter({ maxRequests: config.ingestRatePerMin });
feedLimiter.start();
ingestLimiter.start();

function purgeExpiredFeeds() {
  const removed = store.purgeExpired(config.feedTtlMs);
  if (removed > 0) {
    console.log(`[bridge] purged ${removed} expired feed(s)`);
  }
}

purgeExpiredFeeds();
const purgeTimer = setInterval(purgeExpiredFeeds, 6 * 3_600_000);
purgeTimer.unref?.();

const handler = createHandler({
  store,
  keyMatcher,
  maxIngestBytes: config.maxIngestBytes,
  feedLimiter,
  ingestLimiter,
  version: config.version,
  log: (event, details) => console.log(`[bridge] ${event} ${JSON.stringify(details)}`),
});

const server = createServer((req, res) => {
  handler(req, res).catch((error) => {
    console.error("[bridge] unhandled handler error", String(error?.message ?? error));
    if (!res.headersSent) {
      res.writeHead(500, { "content-type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ ok: false, error: "internal_error" }));
    } else {
      res.end();
    }
  });
});

server.listen(config.port, config.host, () => {
  console.log(`[bridge] steam-calendar-bridge ${config.version} listening on ${config.host}:${config.port}`);
});

let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[bridge] ${signal} received, shutting down`);
  server.close(() => {
    feedLimiter.stop();
    ingestLimiter.stop();
    clearInterval(purgeTimer);
    store.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 5000).unref?.();
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));