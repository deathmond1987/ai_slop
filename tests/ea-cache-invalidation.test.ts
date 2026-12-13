import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { register } from "node:module";

register(new URL("./ts-extension-resolver.mjs", import.meta.url).href, import.meta.url);

const tempDir = mkdtempSync(path.join(os.tmpdir(), "steam-calendar-ea-invalidation-"));
process.env.DB_SQLITE_PATH = path.join(tempDir, "ea-invalidation.sqlite");
process.env.DB_ENCRYPTION_KEY = "0123456789abcdef".repeat(4);

const { cacheGet, cacheSet } = await import("../lib/cache-store.ts");
const { EARLY_ACCESS_OWNED_CACHE_PREFIX } = await import("../lib/early-access-core.ts");
const { keyHash } = await import("../lib/key-hash.ts");
const { saveUserSettings } = await import("../lib/auth-store.ts");

test.after(() => {
  rmSync(tempDir, { recursive: true, force: true });
});

test("L-05: saving settings deletes the user's early-access session cache", async () => {
  const steamId = "76561198000000001";
  const apiKey = "test-api-key";
  const eaKey = `${EARLY_ACCESS_OWNED_CACHE_PREFIX}getitems2:${steamId}:${keyHash(apiKey)}:US`;
  await cacheSet(eaKey, { ready: true, games: [] }, 600_000);

  const saved = await saveUserSettings(steamId, { storeCc: "DE" });

  assert.equal(saved, true);
  assert.equal(
    await cacheGet(eaKey),
    undefined,
    "a settings change must delete the early-access session cache entry"
  );
});