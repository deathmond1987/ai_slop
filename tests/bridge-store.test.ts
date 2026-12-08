import test, { after } from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { register } from "node:module";

register(new URL("./ts-extension-resolver.mjs", import.meta.url).href, import.meta.url);

const tempDir = mkdtempSync(path.join(os.tmpdir(), "steam-calendar-bridge-store-"));
const originalDbPath = process.env.DB_SQLITE_PATH;
process.env.DB_SQLITE_PATH = path.join(tempDir, "bridge-store.sqlite");

const { createDbSession } = await import("../lib/auth-store.ts");
const {
  appendBridgeEvents,
  saveBridgeDeployment,
  getBridgeDeployment,
  getBridgeEvents,
  getBridgeStatus,
  updateBridgePushState,
  deleteBridgeDeployment,
} = await import("../lib/bridge-store.ts");
const { pushCalendarSnapshot, notifyBridgeRevocation } = await import("../lib/calendar-bridge.ts");
const { getStatementRow } = await import("../lib/sqlite.ts");

after(() => {
  if (originalDbPath === undefined) delete process.env.DB_SQLITE_PATH;
  else process.env.DB_SQLITE_PATH = originalDbPath;
  rmSync(tempDir, { recursive: true, force: true });
});

const steamId = "76561198100000001";
const unknownSteamId = "76561198199999999";
const INGEST_KEY = "AbCdEf0123456789_-AbCdEf0123456789_-";
const SSH_KEY = "-----BEGIN OPENSSH PRIVATE KEY-----\nfake-material\n-----END OPENSSH PRIVATE KEY-----\n";

const DEPLOYMENT_INPUT = {
  steamId,
  bridgeUrl: "https://bridge.example.duckdns.org",
  ingestKey: INGEST_KEY,
  sshHost: "203.0.113.10",
  sshPort: 2222,
  sshUser: "deploy",
  sshKey: SSH_KEY,
  hostKeyFingerprint: "SHA256:storedfingerprint",
  remoteDir: "~/steam-calendar-bridge",
  imageTag: "1.0.17",
};

test("deployment roundtrip encrypts secrets and restores them", async () => {
  const sessionToken = await createDbSession({ steamId, displayName: "Bridge Tester" });
  assert.ok(sessionToken);

  const saved = await saveBridgeDeployment(DEPLOYMENT_INPUT);
  assert.equal(saved, true);

  const deployment = await getBridgeDeployment(steamId);
  assert.ok(deployment);
  assert.equal(deployment.bridgeUrl, DEPLOYMENT_INPUT.bridgeUrl);
  assert.equal(deployment.ingestKey, INGEST_KEY);
  assert.equal(deployment.sshKey, SSH_KEY);
  assert.equal(deployment.sshPort, 2222);
  assert.equal(deployment.sshUser, "deploy");
  assert.equal(deployment.hostKeyFingerprint, "SHA256:storedfingerprint");
  assert.equal(deployment.imageTag, "1.0.17");
  assert.ok(deployment.deployedAt > 0);
  assert.equal(deployment.lastHash, undefined);
  assert.equal(deployment.lastPushAt, undefined);
  assert.equal(deployment.lastError, undefined);

  const raw = await getStatementRow<{ key_cipher?: string; ssh_key_cipher?: string }>(
    "SELECT key_cipher, ssh_key_cipher FROM bridge_deployments WHERE steam_id = ?",
    steamId
  );
  assert.ok(raw?.key_cipher);
  assert.ok(!raw.key_cipher?.includes(INGEST_KEY));
  assert.ok(raw.ssh_key_cipher);
  assert.ok(!raw.ssh_key_cipher?.includes("fake-material"));
});

test("status exposes only non-secret fields", async () => {
  const status = await getBridgeStatus(steamId);
  assert.equal(status.configured, true);
  assert.equal(status.domain, "bridge.example.duckdns.org");
  assert.equal(status.bridgeUrl, DEPLOYMENT_INPUT.bridgeUrl);
  assert.equal(status.sshHost, "203.0.113.10");
  assert.equal(status.sshPort, 2222);
  assert.equal(status.sshUser, "deploy");
  assert.equal(status.imageTag, "1.0.17");

  const rawStatus = JSON.stringify(status);
  assert.ok(!rawStatus.includes(INGEST_KEY));
  assert.ok(!rawStatus.includes("fake-material"));

  const missing = await getBridgeStatus(unknownSteamId);
  assert.equal(missing.configured, false);
});

test("push state updates preserve previous values", async () => {
  const withHash = await updateBridgePushState(steamId, { lastHash: "hash-1", lastPushAt: 1000 });
  assert.equal(withHash, true);

  const withError = await updateBridgePushState(steamId, { lastError: "ingest_http_503" });
  assert.equal(withError, true);

  const deployment = await getBridgeDeployment(steamId);
  assert.ok(deployment);
  assert.equal(deployment.lastHash, "hash-1");
  assert.equal(deployment.lastPushAt, 1000);
  assert.equal(deployment.lastError, "ingest_http_503");

  const withSuccess = await updateBridgePushState(steamId, { lastHash: "hash-2", lastPushAt: 2000 });
  assert.equal(withSuccess, true);
  const afterSuccess = await getBridgeDeployment(steamId);
  assert.ok(afterSuccess);
  assert.equal(afterSuccess.lastHash, "hash-2");
  assert.equal(afterSuccess.lastPushAt, 2000);
  assert.equal(afterSuccess.lastError, undefined);

  assert.equal(await updateBridgePushState(unknownSteamId, { lastHash: "x" }), false);
});

test("redeploy resets push state", async () => {
  await saveBridgeDeployment({ ...DEPLOYMENT_INPUT, imageTag: "1.0.18" });
  await updateBridgePushState(steamId, { lastHash: "hash-1", lastPushAt: 1000, lastError: "boom" });

  await saveBridgeDeployment(DEPLOYMENT_INPUT);
  const deployment = await getBridgeDeployment(steamId);
  assert.ok(deployment);
  assert.equal(deployment.imageTag, "1.0.17");
  assert.equal(deployment.lastHash, undefined);
  assert.equal(deployment.lastPushAt, undefined);
  assert.equal(deployment.lastError, undefined);
});

test("bridge sync paths are inert without a deployment", async () => {
  const push = await pushCalendarSnapshot(unknownSteamId);
  assert.equal(push.pushed, false);
  assert.equal(push.reason, "not_configured");

  const revoke = await notifyBridgeRevocation(unknownSteamId, "sometoken");
  assert.equal(revoke, false);
});

test("bridge events roundtrip, limit and pruning", async () => {
  const appended = await appendBridgeEvents(steamId, [
    { createdAt: 1000, message: "ssh deploy@203.0.113.10:22" },
    { createdAt: 1001, message: "image ghcr.io/example/bridge:1.0.18" },
    { createdAt: 1002, message: "health: ok" },
  ]);
  assert.equal(appended, true);

  const events = await getBridgeEvents(steamId, 25);
  assert.equal(events.length, 3);
  assert.deepEqual(
    events.map((event) => event.message),
    [
      "ssh deploy@203.0.113.10:22",
      "image ghcr.io/example/bridge:1.0.18",
      "health: ok",
    ]
  );
  assert.ok(events.every((event) => typeof event.id === "number" && event.id > 0));
  assert.ok((events[0]?.createdAt ?? 0) < (events[1]?.createdAt ?? 0));

  const limited = await getBridgeEvents(steamId, 2);
  assert.equal(limited.length, 2);
  assert.deepEqual(
    limited.map((event) => event.message),
    ["image ghcr.io/example/bridge:1.0.18", "health: ok"]
  );

  const many = Array.from({ length: 250 }, (_, index) => ({
    createdAt: 2000 + index,
    message: `line ${index}`,
  }));
  assert.equal(await appendBridgeEvents(steamId, many), true);
  const pruned = await getBridgeEvents(steamId, 500);
  assert.equal(pruned.length, 200);
  assert.equal(pruned[0]?.message, "line 50");
  assert.equal(pruned[199]?.message, "line 249");

  assert.equal(
    await appendBridgeEvents(unknownSteamId, [{ createdAt: 1, message: "orphan" }]),
    false
  );
  assert.deepEqual(await getBridgeEvents(unknownSteamId, 25), []);

  assert.equal(await appendBridgeEvents(steamId, []), true);
});

test("delete removes the deployment row", async () => {
  const deleted = await deleteBridgeDeployment(steamId);
  assert.equal(deleted, true);

  const deployment = await getBridgeDeployment(steamId);
  assert.equal(deployment, undefined);
  assert.equal((await getBridgeStatus(steamId)).configured, false);
  assert.equal(await deleteBridgeDeployment(unknownSteamId), true);
});