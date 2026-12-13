import process from "node:process";
import { spawn } from "node:child_process";
import { Buffer } from "node:buffer";
import { randomBytes, scryptSync } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const SESSION_SECRET_KEY = "session_secret";
const CIPHER_SALT = "steam-calendar:settings:v1";
const LEGACY_SECRET_FILE = path.join(process.cwd(), ".session-secret.local");
const DB_FILE =
  process.env.DB_SQLITE_PATH ||
  process.env.CACHE_SQLITE_PATH ||
  path.join(process.cwd(), "data", "steam-calendar.sqlite");

// The application (lib/sqlite.ts) owns the full schema and its migrations;
// the entrypoint only needs app_settings to store the session secret.
const APP_SETTINGS_SCHEMA = `
CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
`;

const GET_APP_SETTING_SQL = "SELECT value FROM app_settings WHERE key = ?";
const UPSERT_APP_SETTING_SQL = `INSERT INTO app_settings (key, value, updated_at)
 VALUES (?, ?, ?)
 ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`;

function readLegacySecret() {
  try {
    if (existsSync(LEGACY_SECRET_FILE)) {
      const existing = readFileSync(LEGACY_SECRET_FILE, "utf8").trim();
      if (existing.length >= 32) return existing;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function writeLegacySecret(secret) {
  try {
    writeFileSync(LEGACY_SECRET_FILE, `${secret}\n`, { mode: 0o600 });
  } catch {
    return undefined;
  }
  return undefined;
}

function deriveEncryptionKey(secret) {
  return scryptSync(secret, Buffer.from(CIPHER_SALT, "utf8"), 32);
}

// The launchers (docker-compose.yml, scripts/docker-run.sh) pass the published
// host port as PUBLIC_PORT. AUTH_BASE_URL is the browser-facing origin, so a
// mismatch means Steam login will redirect to a port nothing listens on.
function warnOnPublishedPortMismatch() {
  const baseUrl = process.env.AUTH_BASE_URL?.trim();
  const published = process.env.PUBLIC_PORT?.trim();
  if (!baseUrl || !published) return;

  let url;
  try {
    url = new URL(baseUrl);
  } catch {
    return;
  }

  if (!url.port || url.port === published) return;
  process.stdout.write(
    `WARNING: AUTH_BASE_URL points at port ${url.port}, but the container publishes port ${published} (PUBLIC_PORT). ` +
      `Steam login will send the browser to port ${url.port}. Align AUTH_BASE_URL with the published port or unset it so it is derived automatically.\n`
  );
}

async function prepareKeys() {
  const dir = path.dirname(DB_FILE);
  if (dir) mkdirSync(dir, { recursive: true });

  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(DB_FILE);

  try {
    db.exec("PRAGMA journal_mode = WAL");
    db.exec("PRAGMA busy_timeout = 5000");
    db.exec("PRAGMA synchronous = NORMAL");
    db.exec("PRAGMA temp_store = MEMORY");
    db.exec("PRAGMA cache_size = -20000");
    db.exec("PRAGMA foreign_keys = ON");
    db.exec(APP_SETTINGS_SCHEMA);

    const row = db.prepare(GET_APP_SETTING_SQL).get(SESSION_SECRET_KEY);
    let secret = typeof row?.value === "string" ? row.value : undefined;

    if (!secret) {
      secret = process.env.SESSION_PASSWORD || readLegacySecret() || randomBytes(32).toString("hex");
      db.prepare(UPSERT_APP_SETTING_SQL).run(SESSION_SECRET_KEY, secret, Date.now());
      writeLegacySecret(secret);
    }

    if (!process.env.DB_ENCRYPTION_KEY) {
      process.env.DB_ENCRYPTION_KEY = deriveEncryptionKey(secret).toString("hex");
    }
  } finally {
    db.close();
  }
}

async function main() {
  warnOnPublishedPortMismatch();

  try {
    await prepareKeys();
    process.stdout.write(`Prepared keys for ${DB_FILE}\n`);
  } catch (error) {
    const uid = process.getuid ? process.getuid() : "unknown";
    const message = error instanceof Error ? error.message : String(error);
    process.stdout.write(
      `Entrypoint failed to prepare ${DB_FILE}. Ensure the mounted data directory is writable by uid ${uid}: ${message}\n`
    );
    process.exitCode = 1;
    return;
  }

  const child = spawn(process.execPath, ["server.js"], {
    stdio: ["inherit", "pipe", "pipe"],
    env: process.env,
  });

  if (child.stdout) child.stdout.pipe(process.stdout);
  if (child.stderr) child.stderr.pipe(process.stdout);

  let closing = false;
  let exited = false;
  let closed = false;
  let exitStatus = 1;

  function shutdown(signal) {
    if (closing) return;
    closing = true;
    child.kill(signal);
  }

  function maybeFinish() {
    if (exited && closed) process.exitCode = exitStatus;
  }

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));

  child.on("error", (error) => {
    const message = error instanceof Error ? error.message : String(error);
    process.stdout.write(`Entrypoint failed to start server.js: ${message}\n`);
    process.exitCode = 1;
  });

  child.on("exit", (code, signal) => {
    exited = true;
    if (signal === "SIGINT") {
      exitStatus = 130;
    } else if (signal === "SIGTERM") {
      exitStatus = 143;
    } else {
      exitStatus = code ?? 1;
    }
    maybeFinish();
  });

  child.on("close", () => {
    closed = true;
    maybeFinish();
  });
}

void main();
