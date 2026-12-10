import test, { after } from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { register } from "node:module";

register(new URL("./ts-extension-resolver.mjs", import.meta.url).href, import.meta.url);

const tempDir = mkdtempSync(path.join(os.tmpdir(), "steam-calendar-session-expiry-"));
process.env.DB_SQLITE_PATH = path.join(tempDir, "sessions.sqlite");
process.env.DB_ENCRYPTION_KEY = "0123456789abcdef".repeat(4);

after(() => {
  rmSync(tempDir, { recursive: true, force: true });
});

const { createDbSession, getSteamSessionDataFromToken, hashToken } = await import("../lib/auth-store.ts");
const { getStatementRow, runStatement } = await import("../lib/sqlite.ts");

const DAY_MS = 24 * 60 * 60 * 1000;
const OLD_TTL_MS = 30 * DAY_MS;

test("a fresh session survives well past the old 30-day window", async () => {
  const token = await createDbSession({ steamId: "76561198100000001" });
  assert.ok(token);

  const realNow = Date.now;
  Date.now = () => realNow() + 31 * DAY_MS;
  try {
    const session = await getSteamSessionDataFromToken(token);
    assert.ok(session?.steamId, "the session should still be valid after 31 days");
  } finally {
    Date.now = realNow;
  }
});

test("touch lifts a legacy 30-day session to the new effectively-infinite TTL", async () => {
  const steamId = "76561198100000002";
  const token = await createDbSession({ steamId });
  assert.ok(token);

  // Simulate a row written by the old 30-day policy.
  const ok = await runStatement(
    "UPDATE sessions SET expires_at = ? WHERE token_hash = ?",
    Date.now() + OLD_TTL_MS,
    hashToken(token)
  );
  assert.ok(ok);

  const session = await getSteamSessionDataFromToken(token);
  assert.ok(session?.steamId);

  // The touch runs detached; poll until it has extended expires_at.
  const deadline = Date.now() + 2_000;
  let expiresAt = 0;
  while (Date.now() < deadline) {
    const row = await getStatementRow<{ expires_at: number }>(
      "SELECT expires_at FROM sessions WHERE token_hash = ?",
      hashToken(token)
    );
    expiresAt = row?.expires_at ?? 0;
    if (expiresAt > Date.now() + OLD_TTL_MS) break;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.ok(expiresAt > Date.now() + OLD_TTL_MS, "touch should extend expires_at");

  const realNow = Date.now;
  Date.now = () => realNow() + 31 * DAY_MS;
  try {
    const lifted = await getSteamSessionDataFromToken(token);
    assert.ok(lifted?.steamId, "the lifted session should still be valid");
  } finally {
    Date.now = realNow;
  }
});

test("session constants and proxy pin the never-expire policy", () => {
  const authStore = readFileSync(new URL("../lib/auth-store.ts", import.meta.url), "utf8");
  const session = readFileSync(new URL("../lib/session.ts", import.meta.url), "utf8");
  const proxy = readFileSync(new URL("../proxy.ts", import.meta.url), "utf8");

  assert.match(authStore, /const SESSION_TTL_MS = 100 \* 365 \* 24 \* 60 \* 60 \* 1000;/);
  assert.match(
    authStore,
    /TOUCH_SESSION_SQL = "UPDATE sessions SET last_seen_at = \?, expires_at = \?/
  );
  assert.match(session, /const SESSION_MAX_AGE = 60 \* 60 \* 24 \* 400;/);
  assert.match(proxy, /maxAge: SESSION_MAX_AGE_SECONDS/);
  assert.match(proxy, /shouldUseSecureSessionCookie\(request\.headers\)/);

  const sessionCookieName = session.match(/SESSION_COOKIE = "([^"]+)"/)?.[1];
  const proxyCookieName = proxy.match(/const SESSION_COOKIE = "([^"]+)"/)?.[1];
  assert.ok(sessionCookieName && proxyCookieName);
  assert.equal(sessionCookieName, proxyCookieName, "cookie names must stay in sync");
});