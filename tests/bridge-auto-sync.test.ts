import "./register-test-resolver.mjs";
import test, { after } from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { mkdtempSync, rmSync } from "node:fs";

const tempDir = mkdtempSync(path.join(os.tmpdir(), "steam-calendar-bridge-auto-sync-"));
const originalDbPath = process.env.DB_SQLITE_PATH;
const originalIntervalEnv = process.env.BRIDGE_AUTO_SYNC_INTERVAL_HOURS;
process.env.DB_SQLITE_PATH = path.join(tempDir, "bridge-auto-sync.sqlite");

const { createDbSession } = await import("../lib/auth-store.ts");
const {
  saveBridgeDeployment,
  listBridgeDeploymentSteamIds,
  getBridgeEvents,
} = await import("../lib/bridge-store.ts");
const {
  parseBridgeAutoSyncIntervalHours,
  runBridgeAutoSyncPass,
  startBridgeAutoSync,
  BRIDGE_AUTO_SYNC_DEFAULT_INTERVAL_HOURS,
} = await import("../lib/bridge-auto-sync.ts");

after(() => {
  if (originalDbPath === undefined) delete process.env.DB_SQLITE_PATH;
  else process.env.DB_SQLITE_PATH = originalDbPath;
  if (originalIntervalEnv === undefined) delete process.env.BRIDGE_AUTO_SYNC_INTERVAL_HOURS;
  else process.env.BRIDGE_AUTO_SYNC_INTERVAL_HOURS = originalIntervalEnv;
  rmSync(tempDir, { recursive: true, force: true });
});

function deploymentInput(steamId: string) {
  return {
    steamId,
    bridgeUrl: "https://bridge.example.duckdns.org",
    ingestKey: "AbCdEf0123456789_-AbCdEf0123456789_-",
    sshHost: "203.0.113.10",
    sshPort: 2222,
    sshUser: "deploy",
    sshKey: "-----BEGIN OPENSSH PRIVATE KEY-----\nfake-material\n-----END OPENSSH PRIVATE KEY-----\n",
    remoteDir: "~/steam-calendar-bridge",
    imageTag: "1.2.19",
  };
}

async function seedDeployment(steamId: string): Promise<void> {
  assert.ok(await createDbSession({ steamId, displayName: "Auto Sync Tester" }));
  assert.equal(await saveBridgeDeployment(deploymentInput(steamId)), true);
}

test("parseBridgeAutoSyncIntervalHours defaults, disables and falls back", () => {
  assert.equal(BRIDGE_AUTO_SYNC_DEFAULT_INTERVAL_HOURS, 6);
  assert.equal(parseBridgeAutoSyncIntervalHours(undefined), 6);
  assert.equal(parseBridgeAutoSyncIntervalHours(""), 6);
  assert.equal(parseBridgeAutoSyncIntervalHours("   "), 6);
  assert.equal(parseBridgeAutoSyncIntervalHours("0"), 0);
  assert.equal(parseBridgeAutoSyncIntervalHours("-3"), 0);
  assert.equal(parseBridgeAutoSyncIntervalHours("12"), 12);
  assert.equal(parseBridgeAutoSyncIntervalHours("0.5"), 0.5);
  assert.equal(parseBridgeAutoSyncIntervalHours("168"), 168);
  assert.equal(parseBridgeAutoSyncIntervalHours("abc"), 6);
  assert.equal(parseBridgeAutoSyncIntervalHours("200"), 6);
});

test("auto-sync pass is inert without deployments", async () => {
  assert.deepEqual(await listBridgeDeploymentSteamIds(), []);

  const calls: string[] = [];
  await runBridgeAutoSyncPass(async (steamId) => {
    calls.push(steamId);
    return { pushed: false, reason: "unchanged" };
  });
  assert.deepEqual(calls, []);
});

const PUSHED_ID = "76561198100000010";
const UNCHANGED_ID = "76561198100000011";
const ERROR_ID = "76561198100000012";
const THROWING_ID = "76561198100000013";

test("auto-sync pass pushes every deployment and logs only pushes and errors", async () => {
  await seedDeployment(PUSHED_ID);
  await seedDeployment(UNCHANGED_ID);
  await seedDeployment(ERROR_ID);
  await seedDeployment(THROWING_ID);
  assert.deepEqual(await listBridgeDeploymentSteamIds(), [
    PUSHED_ID,
    UNCHANGED_ID,
    ERROR_ID,
    THROWING_ID,
  ]);

  const calls: string[] = [];
  await runBridgeAutoSyncPass(async (steamId) => {
    calls.push(steamId);
    if (steamId === PUSHED_ID) return { pushed: true };
    if (steamId === UNCHANGED_ID) return { pushed: false, reason: "unchanged" };
    if (steamId === ERROR_ID) return { pushed: false, reason: "error", detail: "ingest_http_500" };
    throw new Error("boom");
  });

  assert.deepEqual(calls, [PUSHED_ID, UNCHANGED_ID, ERROR_ID, THROWING_ID]);
  assert.deepEqual(
    (await getBridgeEvents(PUSHED_ID, 25)).map((event) => event.message),
    ["auto-sync: ok"]
  );
  assert.deepEqual(await getBridgeEvents(UNCHANGED_ID, 25), []);
  assert.deepEqual(
    (await getBridgeEvents(ERROR_ID, 25)).map((event) => event.message),
    ["auto-sync: error: ingest_http_500"]
  );
  assert.deepEqual(await getBridgeEvents(THROWING_ID, 25), []);
});

test("overlapping auto-sync passes are skipped while one is in flight", async () => {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });

  let calls = 0;
  const first = runBridgeAutoSyncPass(async () => {
    calls += 1;
    await gate;
    return { pushed: false, reason: "unchanged" };
  });
  const second = runBridgeAutoSyncPass(async () => {
    calls += 1;
    return { pushed: false, reason: "unchanged" };
  });
  await second;
  release();
  await first;
  assert.equal(calls, 4);
});

test("startBridgeAutoSync respects the interval env and is idempotent", () => {
  process.env.BRIDGE_AUTO_SYNC_INTERVAL_HOURS = "0";
  assert.equal(startBridgeAutoSync(), null);

  process.env.BRIDGE_AUTO_SYNC_INTERVAL_HOURS = "6";
  const stop = startBridgeAutoSync();
  assert.ok(typeof stop === "function");
  assert.equal(startBridgeAutoSync(), null);
  stop?.();

  delete process.env.BRIDGE_AUTO_SYNC_INTERVAL_HOURS;
  const stopDefault = startBridgeAutoSync();
  assert.ok(typeof stopDefault === "function");
  stopDefault?.();
});