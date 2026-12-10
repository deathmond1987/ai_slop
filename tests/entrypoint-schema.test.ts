import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const entrypoint = readFileSync(new URL("../docker/entrypoint.mjs", import.meta.url), "utf8");
const sqlite = readFileSync(new URL("../lib/sqlite.ts", import.meta.url), "utf8");

test("docker entrypoint only creates the app_settings table it needs for the session secret", () => {
  // The entrypoint runs under plain node before the app boots, so it must not
  // carry its own copy of the schema: lib/sqlite.ts owns it and migrates on
  // first access. Only one CREATE TABLE (app_settings) and no indexes or
  // migrations may remain here, or the two schemas drift apart again.
  assert.equal((entrypoint.match(/CREATE TABLE/g) ?? []).length, 1);
  assert.match(entrypoint, /CREATE TABLE IF NOT EXISTS app_settings/);
  assert.equal((entrypoint.match(/CREATE INDEX/g) ?? []).length, 0);
  assert.equal((entrypoint.match(/ALTER TABLE/g) ?? []).length, 0);
  for (const table of ["cache_entries", "users", "user_settings", "sessions", "calendar_feeds", "bridge_deployments", "homepage_api_tokens"]) {
    assert.ok(!entrypoint.includes(table), `entrypoint must not reference ${table}`);
  }
  assert.ok(!entrypoint.includes("migrateUserSettings"));
});

test("docker entrypoint keeps the session-secret and encryption-key flow intact", () => {
  assert.match(entrypoint, /SESSION_SECRET_KEY/);
  assert.match(entrypoint, /DB_ENCRYPTION_KEY/);
  assert.match(entrypoint, /deriveEncryptionKey/);
  assert.match(entrypoint, /spawn\(process\.execPath, \["server\.js"\]/);
  assert.match(entrypoint, /env: process\.env/);
});

test("lib/sqlite.ts remains the single source of truth for the full schema", () => {
  assert.match(sqlite, /bridge_deployments/);
  assert.match(sqlite, /homepage_api_tokens/);
  assert.match(sqlite, /CREATE TABLE IF NOT EXISTS user_settings/);
  assert.match(sqlite, /ALTER TABLE user_settings ADD COLUMN proxy_url_cipher TEXT/);
});