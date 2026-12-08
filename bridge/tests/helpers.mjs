import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createKeyMatcher } from "../lib/keys.mjs";
import { createHandler } from "../lib/handler.mjs";
import { createRateLimiter } from "../lib/ratelimit.mjs";
import { openStore } from "../lib/store.mjs";

export async function startTestServer(options = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), "bridge-test-"));
  const dbPath = options.dbPath ?? path.join(dir, "bridge.sqlite");
  const store = openStore(dbPath);
  const feedLimiter =
    options.feedLimiter === false
      ? undefined
      : createRateLimiter({ maxRequests: options.feedRatePerMin ?? 1000 });
  const ingestLimiter =
    options.ingestLimiter === false
      ? undefined
      : createRateLimiter({ maxRequests: options.ingestRatePerMin ?? 1000 });

  const handler = createHandler({
    store,
    keyMatcher: createKeyMatcher(options.keys ?? "test-key"),
    maxIngestBytes: options.maxIngestBytes ?? 5 * 1024 * 1024,
    feedLimiter,
    ingestLimiter,
    version: options.version ?? "test",
    log: () => {},
  });

  const server = createServer(handler);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();

  return {
    url: `http://127.0.0.1:${address.port}`,
    store,
    dbPath,
    async close() {
      await new Promise((resolve) => server.close(resolve));
      feedLimiter?.stop();
      ingestLimiter?.stop();
      store.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

export const SAMPLE_ICS = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "PRODID:-//Steam Calendar//Test//EN",
  "BEGIN:VEVENT",
  "UID:test-event-1@steam-calendar",
  "DTSTART;VALUE=DATE:20270115",
  "SUMMARY:Test Game",
  "END:VEVENT",
  "END:VCALENDAR",
  "",
].join("\r\n");