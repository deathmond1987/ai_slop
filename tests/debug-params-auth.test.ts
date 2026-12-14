import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { mkdtempSync } from "node:fs";
import { register } from "node:module";

register(new URL("./ts-extension-resolver.mjs", import.meta.url).href, import.meta.url);

process.env.DB_SQLITE_PATH = path.join(mkdtempSync(path.join(os.tmpdir(), "debug-params-")), "db.sqlite");
process.env.APP_DEBUG = "1";
delete process.env.DOWNLOAD_PARAMS_DEBUG;

const { GET } = await import("../app/api/debug/download-params/route.ts");
const { __setSession } = await import("../tests/session-stub.ts");
const SESSION = { steamId: "76561198000000001" };

test("N-14: debug params endpoint requires a session even when debug is on", async () => {
  __setSession(null);
  try {
    const res = await GET();
    assert.equal(res.status, 401);
  } finally {
    __setSession(SESSION);
  }
});

test("N-14: debug params endpoint serves an authenticated session", async () => {
  __setSession(SESSION);
  const res = await GET();
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.ok(body.downloadParams);
});

test("N-14: debug params endpoint stays 404 when debug is off", async () => {
  delete process.env.APP_DEBUG;
  try {
    const res = await GET();
    assert.equal(res.status, 404);
  } finally {
    process.env.APP_DEBUG = "1";
  }
});