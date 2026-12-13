import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { register } from "node:module";

register(new URL("./ts-extension-resolver.mjs", import.meta.url).href, import.meta.url);

const tempDir = mkdtempSync(path.join(os.tmpdir(), "steam-calendar-bridge-url-"));
process.env.DB_SQLITE_PATH = path.join(tempDir, "bridge-url.sqlite");
process.env.DB_ENCRYPTION_KEY = "0123456789abcdef".repeat(4);

const { createDbSession } = await import("../lib/auth-store.ts");
const { normalizeBridgeUrl, bridgeEndpointUrl } = await import("../lib/bridge-url.ts");
const { getBridgeDeployment, saveBridgeDeployment } = await import("../lib/bridge-store.ts");
const { notifyBridgeRevocation } = await import("../lib/calendar-bridge.ts");
const { getDb } = await import("../lib/sqlite.ts");

test.after(() => {
  rmSync(tempDir, { recursive: true, force: true });
});

const DEPLOYMENT_BASE = {
  sshHost: "bridge-host.test",
  sshPort: 22,
  sshUser: "deploy",
  sshKey: "key-material",
  remoteDir: "/srv/bridge",
  imageTag: "latest",
};

test("L-08: bridgeEndpointUrl collapses trailing slashes before joining the path", () => {
  assert.equal(
    bridgeEndpointUrl("https://bridge.example.test/", "/ingest"),
    "https://bridge.example.test/ingest"
  );
  assert.equal(
    bridgeEndpointUrl("https://bridge.example.test", "/ingest"),
    "https://bridge.example.test/ingest"
  );
  assert.equal(
    bridgeEndpointUrl("https://bridge.example.test///", "/ingest"),
    "https://bridge.example.test/ingest"
  );
  assert.equal(normalizeBridgeUrl("https://bridge.example.test/"), "https://bridge.example.test");
});

test("L-08: saveBridgeDeployment normalizes a trailing slash on write", async () => {
  const steamId = "76561198000000101";
  await createDbSession({ steamId, displayName: "L-08 Tester" });
  const saved = await saveBridgeDeployment({
    ...DEPLOYMENT_BASE,
    steamId,
    bridgeUrl: "https://bridge.example.test/",
    ingestKey: "ingest-key-1",
  });
  assert.equal(saved, true);
  const deployment = await getBridgeDeployment(steamId);
  assert.equal(deployment?.bridgeUrl, "https://bridge.example.test");
});

test("L-08: revocation targets the collapsed /ingest URL even for a dirty stored row", async () => {
  const steamId = "76561198000000102";
  await createDbSession({ steamId, displayName: "L-08 Tester" });
  const saved = await saveBridgeDeployment({
    ...DEPLOYMENT_BASE,
    steamId,
    bridgeUrl: "https://bridge2.example.test",
    ingestKey: "ingest-key-2",
  });
  assert.equal(saved, true);
  const db = await getDb();
  db?.exec(
    `UPDATE bridge_deployments SET bridge_url = 'https://bridge2.example.test/' WHERE steam_id = '${steamId}'`
  );

  const captured: string[] = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = ((input: unknown) => {
    captured.push(String(input));
    return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }));
  }) as unknown as typeof fetch;
  let revoked = false;
  try {
    revoked = await notifyBridgeRevocation(steamId, "feed-token-1");
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(revoked, true);
  assert.deepEqual(captured, ["https://bridge2.example.test/ingest"]);
});

test("L-08: calendar-bridge joins every bridge request URL through bridgeEndpointUrl", () => {
  const source = readFileSync(new URL("../lib/calendar-bridge.ts", import.meta.url), "utf8");
  assert.ok(
    !source.includes("${deployment.bridgeUrl}/ingest"),
    "push and revocation must not join the raw stored URL"
  );
  assert.ok(
    !source.includes("bridgeUrl.replace"),
    "slash trimming must live in bridgeEndpointUrl, not at call sites"
  );
  const joins = source.match(/bridgeEndpointUrl\(/g)?.length ?? 0;
  assert.ok(joins >= 4, `expected four bridgeEndpointUrl call sites, found ${joins}`);
});