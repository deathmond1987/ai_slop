import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { register } from "node:module";

register(new URL("./ts-extension-resolver.mjs", import.meta.url).href, import.meta.url);

const tempDir = mkdtempSync(path.join(os.tmpdir(), "steam-calendar-release-date-delete-"));
process.env.DB_SQLITE_PATH = path.join(tempDir, "steam-calendar.sqlite");

const { DELETE } = await import("../app/api/release-date/route.ts");

test.after(() => {
  rmSync(tempDir, { recursive: true, force: true });
});

async function deleteWithAppid(body: unknown): Promise<Response> {
  return DELETE(
    new Request("http://localhost/api/release-date", {
      method: "DELETE",
      body: JSON.stringify(body),
    }),
  );
}

test("L-01: DELETE with a missing appid reports failure with 400, not 200", async () => {
  const response = await deleteWithAppid({});
  assert.equal(response.status, 400);
  const body = (await response.json()) as { ok: boolean };
  assert.equal(body.ok, false);
});

test("L-01: DELETE with a broken appid reports failure with 400, not 200", async () => {
  const response = await deleteWithAppid({ appid: "not-a-number" });
  assert.equal(response.status, 400);
  const body = (await response.json()) as { ok: boolean };
  assert.equal(body.ok, false);
});