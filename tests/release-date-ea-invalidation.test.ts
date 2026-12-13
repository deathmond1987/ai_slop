import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { register } from "node:module";

register(new URL("./ts-extension-resolver.mjs", import.meta.url).href, import.meta.url);

const tempDir = mkdtempSync(path.join(os.tmpdir(), "steam-calendar-rd-ea-"));
process.env.DB_SQLITE_PATH = path.join(tempDir, "rd-ea.sqlite");
process.env.DB_ENCRYPTION_KEY = "0123456789abcdef".repeat(4);

const { cacheGet, cacheSet } = await import("../lib/cache-store.ts");
const { earlyAccessStoreCc } = await import("../lib/early-access-core.ts");
const { saveUserSettings } = await import("../lib/auth-store.ts");
const { __setSession } = await import("./session-stub.ts");
const { POST, DELETE } = await import("../app/api/release-date/route.ts");

test.after(() => {
  rmSync(tempDir, { recursive: true, force: true });
});

test.before(async () => {
  await saveUserSettings("76561198000000001", { storeCc: "us" });
});

test.beforeEach(() => {
  __setSession({ steamId: "76561198000000001", storeCc: "us" });
});

test("L-07: POST /api/release-date drops the cached EA status for the edited appid", async () => {
  const appid = 1234567;
  const key = `earlyaccess:getitems:v3:${earlyAccessStoreCc("us")}:${appid}`;
  await cacheSet(key, { appid, earlyAccess: true }, 24 * 60 * 60 * 1000);

  const res = await POST(
    new Request("http://localhost/api/release-date", {
      method: "POST",
      body: JSON.stringify({ appid, releaseDate: "2026-09-01" }),
    })
  );

  assert.equal(res.status, 200);
  assert.equal(
    await cacheGet(key),
    undefined,
    "a manual date edit must drop the stale EA status entry so reconcile sees fresh data"
  );
});

test("L-07: DELETE /api/release-date drops the cached EA status for the removed appid", async () => {
  const appid = 7654321;
  const key = `earlyaccess:getitems:v3:${earlyAccessStoreCc("us")}:${appid}`;
  await cacheSet(key, { appid, earlyAccess: true }, 600_000);

  const res = await DELETE(
    new Request("http://localhost/api/release-date", {
      method: "DELETE",
      body: JSON.stringify({ appid }),
    })
  );

  assert.equal(res.status, 200);
  assert.equal(
    await cacheGet(key),
    undefined,
    "removing a manual date must drop the stale EA status entry"
  );
});