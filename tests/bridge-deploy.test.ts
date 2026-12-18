import "./register-test-resolver.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const {
  DEFAULT_BRIDGE_IMAGE_REPO,
  DEFAULT_REMOTE_DIR,
  buildRemoteCompose,
  buildRemoteCaddyfile,
  buildRemoteSourceCompose,
  deployBridge,
  disconnectBridge,
  formatHostKeyFingerprint,
  generateIngestKey,
  normalizeBridgeDomain,
  normalizeImageTag,
  normalizeRemoteDir,
  normalizeSshHost,
  normalizeSshPort,
  normalizeSshUser,
  readBridgeSourceFiles,
  sanitizeRemoteDetail,
} = await import("../lib/bridge-deploy.ts");

interface FakeConnectOptions {
  host: string;
  port: number;
  username: string;
  privateKey: string;
  expectedHostKeyFingerprint?: string;
}

const BASE_CONFIG = {
  domain: "bridge.example.duckdns.org",
  sshHost: "203.0.113.10",
  sshPort: 22,
  sshUser: "deploy",
  sshKey: "-----BEGIN OPENSSH PRIVATE KEY-----\nfake\n-----END OPENSSH PRIVATE KEY-----\n",
};

interface FakeSessionOptions {
  composePlugin?: boolean;
  composeLegacy?: boolean;
  mkdirCode?: number;
  rmCode?: number;
  pullCode?: number;
  pullStderr?: string;
  buildCode?: number;
  buildStderr?: string;
  upCode?: number;
  upStderr?: string;
  downCode?: number;
}

function makeFakeSession(options: FakeSessionOptions = {}) {
  const files = new Map<string, string>();
  const dirs = new Set<string>();
  const commands: string[] = [];
  const session = {
    async exec(command: string) {
      commands.push(command);
      if (command.includes("docker compose version")) {
        return options.composePlugin === false
          ? { code: 1, stdout: "", stderr: "docker: 'compose' is not a docker command" }
          : { code: 0, stdout: "Docker Compose version v2.29.0", stderr: "" };
      }
      if (command.includes("docker-compose --version")) {
        return options.composeLegacy === true
          ? { code: 0, stdout: "docker-compose version 1.29.2", stderr: "" }
          : { code: 1, stdout: "", stderr: "docker-compose: not found" };
      }
      if (command.startsWith("rm -rf") && options.rmCode !== undefined) {
        return { code: options.rmCode, stdout: "", stderr: "rm failed" };
      }
      if (command.includes("mkdir -p")) {
        const mkdirPart = command.slice(command.indexOf("mkdir -p"));
        for (const match of mkdirPart.matchAll(/'([^']+)'/g)) dirs.add(match[1]);
        return { code: options.mkdirCode ?? 0, stdout: "", stderr: "" };
      }
      if (command.includes(" build")) {
        return {
          code: options.buildCode ?? 0,
          stdout: "",
          stderr: options.buildStderr ?? "",
        };
      }
      if (command.includes(" pull")) {
        return { code: options.pullCode ?? 0, stdout: "", stderr: options.pullStderr ?? "" };
      }
      if (command.includes(" up -d")) {
        return { code: options.upCode ?? 0, stdout: "", stderr: options.upStderr ?? "" };
      }
      if (command.includes(" down ")) {
        return { code: options.downCode ?? 0, stdout: "", stderr: "" };
      }
      return { code: 1, stdout: "", stderr: `unexpected command: ${command}` };
    },
    async writeFile(remotePath: string, content: string) {
      // Real SFTP writes fail when the parent directory does not exist.
      const parent = remotePath.slice(0, remotePath.lastIndexOf("/"));
      if (parent && !dirs.has(parent)) throw new Error("No such file");
      files.set(remotePath, content);
    },
    async end() {},
  };
  return { session, commands, files };
}

async function makeSourceFixture(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "bridge-src-"));
  await mkdir(path.join(dir, "lib"), { recursive: true });
  await writeFile(path.join(dir, "Dockerfile"), "FROM node:26-alpine\n");
  await writeFile(
    path.join(dir, "package.json"),
    '{"name":"steam-calendar-bridge","version":"1.2.18"}\n'
  );
  await writeFile(path.join(dir, "server.mjs"), "console.log('bridge');\n");
  await writeFile(path.join(dir, "lib", "handler.mjs"), "export function handle() {}\n");
  return dir;
}

async function makeEmptyDir(): Promise<string> {
  return mkdtemp(path.join(os.tmpdir(), "bridge-empty-"));
}

function makeConnector(
  fake: ReturnType<typeof makeFakeSession> | null,
  options: {
    fingerprint?: string;
    error?: Error & { bridgeCode?: string };
    mismatchFingerprint?: string;
  } = {}
) {
  const calls: FakeConnectOptions[] = [];
  return {
    calls,
    async connect(connectOptions: FakeConnectOptions) {
      calls.push(connectOptions);
      if (options.error) throw options.error;
      if (
        options.mismatchFingerprint &&
        connectOptions.expectedHostKeyFingerprint &&
        connectOptions.expectedHostKeyFingerprint !== options.mismatchFingerprint
      ) {
        const error = new Error("host key mismatch") as Error & { bridgeCode?: string };
        error.bridgeCode = "host_key";
        throw error;
      }
      return {
        session: fake?.session ?? makeFakeSession().session,
        hostKeyFingerprint: options.fingerprint ?? "SHA256:fakefingerprint",
      };
    },
  };
}

const HEALTHY_DEPS = {
  checkHealth: async () => ({ ok: true }),
  sleep: async () => {},
};

test("domain normalization accepts hosts and rejects malformed input", () => {
  assert.equal(normalizeBridgeDomain("https://Example.DuckDNS.org/path"), "example.duckdns.org");
  assert.equal(normalizeBridgeDomain("example.duckdns.org."), "example.duckdns.org");
  assert.equal(normalizeBridgeDomain("example.duckdns.org:443"), "example.duckdns.org");
  assert.equal(normalizeBridgeDomain("  sub.domain.co.uk  "), "sub.domain.co.uk");
  assert.equal(normalizeBridgeDomain(""), undefined);
  assert.equal(normalizeBridgeDomain(null), undefined);
  assert.equal(normalizeBridgeDomain("localhost"), undefined);
  assert.equal(normalizeBridgeDomain("not a domain"), undefined);
  assert.equal(normalizeBridgeDomain("-bad.example.com"), undefined);
  assert.equal(normalizeBridgeDomain("bad..example.com"), undefined);
  assert.equal(normalizeBridgeDomain("example.duckdns.org/path"), "example.duckdns.org");
});

test("ssh host, user and port normalization", () => {
  assert.equal(normalizeSshHost("203.0.113.10"), "203.0.113.10");
  assert.equal(normalizeSshHost("my-host.local"), "my-host.local");
  assert.equal(normalizeSshHost("host; rm -rf /"), undefined);
  assert.equal(normalizeSshHost("host with space"), undefined);
  assert.equal(normalizeSshHost(""), undefined);

  assert.equal(normalizeSshUser("root"), "root");
  assert.equal(normalizeSshUser("deploy-user_1"), "deploy-user_1");
  assert.equal(normalizeSshUser("root;ls"), undefined);
  assert.equal(normalizeSshUser("two words"), undefined);
  assert.equal(normalizeSshUser(""), undefined);

  assert.equal(normalizeSshPort(2222), 2222);
  assert.equal(normalizeSshPort("2222"), 2222);
  assert.equal(normalizeSshPort(" 22 "), 22);
  assert.equal(normalizeSshPort("0"), undefined);
  assert.equal(normalizeSshPort("70000"), undefined);
  assert.equal(normalizeSshPort("abc"), undefined);
  assert.equal(normalizeSshPort(""), undefined);
});

test("remote dir and image tag normalization", () => {
  assert.equal(normalizeRemoteDir(null), DEFAULT_REMOTE_DIR);
  assert.equal(normalizeRemoteDir(""), DEFAULT_REMOTE_DIR);
  assert.equal(normalizeRemoteDir("/opt/steam-calendar-bridge"), "/opt/steam-calendar-bridge");
  assert.equal(normalizeRemoteDir("~/bridge/"), "~/bridge");
  assert.equal(normalizeRemoteDir("./rel-dir"), "./rel-dir");
  assert.equal(normalizeRemoteDir("~/../etc"), undefined);
  assert.equal(normalizeRemoteDir("relative/dir"), undefined);
  assert.equal(normalizeRemoteDir("/opt/dir with space"), undefined);
  assert.equal(normalizeRemoteDir("/opt/$(whoami)"), undefined);

  assert.equal(normalizeImageTag(""), "latest");
  assert.equal(normalizeImageTag(null), "latest");
  assert.equal(normalizeImageTag("1.0.17"), "1.0.17");
  assert.equal(normalizeImageTag("latest"), "latest");
  assert.equal(normalizeImageTag("bad tag"), undefined);
  assert.equal(normalizeImageTag("-leading"), undefined);
});

test("ingest keys and fingerprints are safe to store", () => {
  const key = generateIngestKey();
  assert.match(key, /^[A-Za-z0-9_-]{32}$/);
  assert.notEqual(generateIngestKey(), key);

  const fingerprint = formatHostKeyFingerprint(Buffer.from("test-key"));
  assert.match(fingerprint, /^SHA256:[A-Za-z0-9+/]+$/);
});

test("remote output sanitization strips control sequences and caps length", () => {
  assert.equal(sanitizeRemoteDetail(undefined), undefined);
  assert.equal(sanitizeRemoteDetail("   "), undefined);
  assert.equal(sanitizeRemoteDetail("\u001b[31mError\u001b[0m\nsecond line"), "Error second line");
  assert.equal(sanitizeRemoteDetail("x".repeat(500))?.length, 300);
});

test("compose template embeds image, key and healthcheck", () => {
  const compose = buildRemoteCompose({
    imageRef: `${DEFAULT_BRIDGE_IMAGE_REPO}:1.0.17`,
    ingestKey: "abc123",
    domain: "bridge.example.duckdns.org",
  });
  assert.ok(compose.includes(`image: "${DEFAULT_BRIDGE_IMAGE_REPO}:1.0.17"`));
  assert.ok(compose.includes(`BRIDGE_INGEST_KEYS: "abc123"`));
  assert.ok(compose.includes(`BRIDGE_DOMAIN: "bridge.example.duckdns.org"`));
  assert.ok(compose.includes("healthcheck"));
  assert.ok(compose.includes("bridge_data:"));
  assert.ok(compose.includes('caddy:2-alpine'));
});

test("registry compose never overrides the embedded bridge version", () => {
  const compose = buildRemoteCompose({
    imageRef: "ghcr.io/example/bridge:latest",
    ingestKey: "abc123",
    domain: "bridge.example.com",
  });
  assert.ok(!compose.includes("BRIDGE_VERSION"));
});

test("source compose builds ./src and stamps the bridge version", () => {
  const compose = buildRemoteSourceCompose({
    imageRef: "steam-calendar-bridge:local-1.2.18",
    ingestKey: "abc123",
    domain: "bridge.example.com",
    version: "1.2.18",
  });
  assert.ok(compose.includes("build:"));
  assert.ok(compose.includes("context: ./src"));
  assert.ok(compose.includes(`BRIDGE_VERSION: "1.2.18"`));
  assert.ok(compose.includes(`image: "steam-calendar-bridge:local-1.2.18"`));
  assert.ok(compose.includes("healthcheck"));
  assert.ok(compose.includes('caddy:2-alpine'));

  const unversioned = buildRemoteSourceCompose({
    imageRef: "steam-calendar-bridge:local",
    ingestKey: "abc123",
    domain: "bridge.example.com",
  });
  assert.ok(!unversioned.includes("BRIDGE_VERSION"));
});

test("caddyfile template proxies to the bridge container", () => {
  const caddyfile = buildRemoteCaddyfile("bridge.example.com");
  assert.ok(caddyfile.startsWith("bridge.example.com {"));
  assert.ok(caddyfile.includes("reverse_proxy bridge:3001"));
});

test("deploy happy path writes files, pulls, starts and health-checks", async () => {
  const fake = makeFakeSession();
  const connector = makeConnector(fake);
  const healthUrls: string[] = [];
  const outcome = await deployBridge(BASE_CONFIG, {
    connect: connector.connect,
    checkHealth: async (url: string) => {
      healthUrls.push(url);
      return { ok: true, version: "1.2.18" };
    },
    sleep: async () => {},
  });

  assert.equal(outcome.ok, true);
  if (!outcome.ok) return;
  assert.equal(outcome.bridgeUrl, "https://bridge.example.duckdns.org");
  assert.equal(outcome.remoteDir, DEFAULT_REMOTE_DIR);
  assert.equal(outcome.imageTag, "latest");
  assert.equal(outcome.imageRepo, DEFAULT_BRIDGE_IMAGE_REPO);
  assert.match(outcome.ingestKey, /^[A-Za-z0-9_-]{32}$/);
  assert.equal(outcome.hostKeyFingerprint, "SHA256:fakefingerprint");
  assert.equal(outcome.mode, "auto");
  assert.equal(outcome.effectiveMode, "registry");
  assert.equal(outcome.bridgeVersion, "1.2.18");
  assert.deepEqual(healthUrls, ["https://bridge.example.duckdns.org/healthz"]);

  assert.ok(fake.files.has(`${DEFAULT_REMOTE_DIR}/compose.yml`));
  assert.ok(fake.files.has(`${DEFAULT_REMOTE_DIR}/Caddyfile`));
  const compose = fake.files.get(`${DEFAULT_REMOTE_DIR}/compose.yml`) ?? "";
  assert.ok(compose.includes(outcome.ingestKey));

  assert.ok(fake.commands.some((command) => command.startsWith("mkdir -p")));
  assert.ok(fake.commands.some((command) => command.includes("docker compose pull")));
  assert.ok(fake.commands.some((command) => command.includes("up -d --remove-orphans")));
  assert.equal(connector.calls.length, 1);
  assert.equal(connector.calls[0]?.expectedHostKeyFingerprint, undefined);
});

test("deploy logs each step without leaking secrets", async () => {
  const fake = makeFakeSession();
  const lines: string[] = [];
  const ingestKey = generateIngestKey();
  const outcome = await deployBridge(
    { ...BASE_CONFIG, ingestKey },
    {
      connect: makeConnector(fake).connect,
      ...HEALTHY_DEPS,
      onLog: (message: string) => {
        lines.push(message);
      },
    }
  );

  assert.equal(outcome.ok, true);
  assert.ok(lines.includes("ssh deploy@203.0.113.10:22"));
  assert.ok(lines.some((line) => line.startsWith("image ")));
  assert.ok(lines.some((line) => line.startsWith("ssh connected")));
  assert.ok(lines.includes("compose: docker compose"));
  assert.ok(lines.includes(`$ mkdir -p '${DEFAULT_REMOTE_DIR}'`));
  assert.ok(lines.some((line) => line.includes(`write ${DEFAULT_REMOTE_DIR}/compose.yml`)));
  assert.ok(lines.some((line) => line.includes(`write ${DEFAULT_REMOTE_DIR}/Caddyfile`)));
  assert.ok(lines.some((line) => line.includes("docker compose pull")));
  assert.ok(lines.some((line) => line.includes("up -d --remove-orphans")));
  assert.ok(lines.includes("health: ok"));
  assert.ok(!lines.some((line) => line.includes(ingestKey)));
  assert.ok(!lines.some((line) => line.includes("BEGIN OPENSSH PRIVATE KEY")));
});

test("deploy logs registry pull failures and falls back to local sources", async () => {
  const sourceDir = await makeSourceFixture();
  const fake = makeFakeSession({
    pullCode: 1,
    pullStderr: "denied: requested access to the resource is denied",
  });
  const lines: string[] = [];
  const outcome = await deployBridge(
    { ...BASE_CONFIG, bridgeSourceDir: sourceDir },
    {
      connect: makeConnector(fake).connect,
      ...HEALTHY_DEPS,
      onLog: (message: string) => {
        lines.push(message);
      },
    }
  );

  assert.equal(outcome.ok, true);
  if (!outcome.ok) return;
  assert.equal(outcome.effectiveMode, "source");
  assert.ok(lines.some((line) => line.startsWith("registry pull failed")));
  assert.ok(lines.includes("! exit 1: denied: requested access to the resource is denied"));
  assert.ok(lines.includes("falling back to a local source build"));
  assert.ok(fake.commands.some((command) => command.includes("docker compose build")));
  await rm(sourceDir, { recursive: true, force: true });
});

test("disconnect logs remote steps", async () => {
  const fake = makeFakeSession();
  const lines: string[] = [];
  const outcome = await disconnectBridge(
    {
      sshHost: BASE_CONFIG.sshHost,
      sshPort: 22,
      sshUser: BASE_CONFIG.sshUser,
      sshKey: BASE_CONFIG.sshKey,
      remoteDir: DEFAULT_REMOTE_DIR,
    },
    {
      connect: makeConnector(fake).connect,
      onLog: (message: string) => {
        lines.push(message);
      },
    }
  );

  assert.equal(outcome.ok, true);
  assert.ok(lines.some((line) => line.startsWith("ssh connected")));
  assert.ok(lines.some((line) => line.includes("down --remove-orphans")));
});

test("deploy rejects invalid input before connecting", async () => {
  let connected = false;
  const connector = makeConnector(null, {
    error: undefined,
  });
  const trackingConnect = async (options: FakeConnectOptions) => {
    connected = true;
    return connector.connect(options);
  };

  const badDomain = await deployBridge({ ...BASE_CONFIG, domain: "not a domain" }, {
    connect: trackingConnect,
    ...HEALTHY_DEPS,
  });
  assert.equal(badDomain.ok, false);
  if (badDomain.ok) return;
  assert.equal(badDomain.code, "invalid_domain");

  const badUser = await deployBridge({ ...BASE_CONFIG, sshUser: "root;ls" }, {
    connect: trackingConnect,
    ...HEALTHY_DEPS,
  });
  assert.equal(badUser.ok, false);
  if (badUser.ok) return;
  assert.equal(badUser.code, "invalid_ssh_user");

  const badImage = await deployBridge({ ...BASE_CONFIG, imageRepo: "bad repo" }, {
    connect: trackingConnect,
    ...HEALTHY_DEPS,
  });
  assert.equal(badImage.ok, false);
  if (badImage.ok) return;
  assert.equal(badImage.code, "invalid_image");

  assert.equal(connected, false);
});

test("deploy maps auth and host-key failures", async () => {
  const authError = new Error("Auth failed") as Error & { bridgeCode?: string };
  authError.bridgeCode = "auth";
  const authOutcome = await deployBridge(BASE_CONFIG, {
    connect: makeConnector(null, { error: authError }).connect,
    ...HEALTHY_DEPS,
  });
  assert.equal(authOutcome.ok, false);
  if (authOutcome.ok) return;
  assert.equal(authOutcome.code, "auth");

  const hostKeyOutcome = await deployBridge(
    { ...BASE_CONFIG, expectedHostKeyFingerprint: "SHA256:stored" },
    {
      connect: makeConnector(null, { mismatchFingerprint: "SHA256:presented" }).connect,
      ...HEALTHY_DEPS,
    }
  );
  assert.equal(hostKeyOutcome.ok, false);
  if (hostKeyOutcome.ok) return;
  assert.equal(hostKeyOutcome.code, "host_key");
});

test("deploy detects a missing docker compose", async () => {
  const fake = makeFakeSession({ composePlugin: false, composeLegacy: false });
  const outcome = await deployBridge(BASE_CONFIG, {
    connect: makeConnector(fake).connect,
    ...HEALTHY_DEPS,
  });
  assert.equal(outcome.ok, false);
  if (outcome.ok) return;
  assert.equal(outcome.code, "compose_missing");
});

test("deploy falls back to docker-compose when the plugin is absent", async () => {
  const fake = makeFakeSession({ composePlugin: false, composeLegacy: true });
  const outcome = await deployBridge(BASE_CONFIG, {
    connect: makeConnector(fake).connect,
    ...HEALTHY_DEPS,
  });
  assert.equal(outcome.ok, true);
  assert.ok(fake.commands.some((command) => command.includes("docker-compose pull")));
  assert.ok(fake.commands.some((command) => command.includes("docker-compose up -d")));
});

test("deploy surfaces sanitized up, mkdir and source failures", async () => {
  const upFake = makeFakeSession({ upCode: 1, upStderr: "port is already allocated" });
  const upOutcome = await deployBridge(BASE_CONFIG, {
    connect: makeConnector(upFake).connect,
    ...HEALTHY_DEPS,
  });
  assert.equal(upOutcome.ok, false);
  if (upOutcome.ok) return;
  assert.equal(upOutcome.code, "up");
  assert.equal(upOutcome.detail, "port is already allocated");

  const mkdirFake = makeFakeSession({ mkdirCode: 1, pullStderr: "permission denied" });
  const mkdirOutcome = await deployBridge(BASE_CONFIG, {
    connect: makeConnector(mkdirFake).connect,
    ...HEALTHY_DEPS,
  });
  assert.equal(mkdirOutcome.ok, false);
  if (mkdirOutcome.ok) return;
  assert.equal(mkdirOutcome.code, "remote");

  const emptyDir = await makeEmptyDir();
  const pullFake = makeFakeSession({
    pullCode: 1,
    pullStderr: "\u001b[31mpull access denied\u001b[0m\nfor ghcr.io",
  });
  const lines: string[] = [];
  const pullOutcome = await deployBridge(
    { ...BASE_CONFIG, bridgeSourceDir: emptyDir },
    {
      connect: makeConnector(pullFake).connect,
      ...HEALTHY_DEPS,
      onLog: (message: string) => {
        lines.push(message);
      },
    }
  );
  assert.equal(pullOutcome.ok, false);
  if (pullOutcome.ok) return;
  assert.equal(pullOutcome.code, "source_missing");
  assert.ok(lines.includes("registry pull failed: pull access denied for ghcr.io"));
  await rm(emptyDir, { recursive: true, force: true });
});

test("deploy reports health failure after exhausting retries", async () => {
  const fake = makeFakeSession();
  const sleeps: number[] = [];
  const outcome = await deployBridge(BASE_CONFIG, {
    connect: makeConnector(fake).connect,
    checkHealth: async () => ({ ok: false }),
    sleep: async (ms: number) => {
      sleeps.push(ms);
    },
    healthAttempts: 3,
    healthIntervalMs: 250,
  });
  assert.equal(outcome.ok, false);
  if (outcome.ok) return;
  assert.equal(outcome.code, "health");
  assert.ok(outcome.detail?.includes("/healthz"));
  assert.deepEqual(sleeps, [250, 250]);
});

test("readBridgeSourceFiles collects the deployable bridge tree", async () => {
  const sourceDir = await makeSourceFixture();
  const files = await readBridgeSourceFiles(sourceDir);
  const relPaths = files.map((file) => file.relPath);
  assert.deepEqual(relPaths, ["Dockerfile", "package.json", "server.mjs", "lib/handler.mjs"]);
  assert.ok(files.every((file) => file.content.length > 0));
  await rm(sourceDir, { recursive: true, force: true });
});

test("deploy in source mode uploads sources and builds on the remote host", async () => {
  const sourceDir = await makeSourceFixture();
  const fake = makeFakeSession();
  const outcome = await deployBridge(
    { ...BASE_CONFIG, mode: "source", expectedVersion: "1.2.18", bridgeSourceDir: sourceDir },
    { connect: makeConnector(fake).connect, ...HEALTHY_DEPS }
  );

  assert.equal(outcome.ok, true);
  if (!outcome.ok) return;
  assert.equal(outcome.mode, "source");
  assert.equal(outcome.effectiveMode, "source");
  assert.equal(outcome.bridgeVersion, "1.2.18");

  assert.ok(fake.files.has(`${DEFAULT_REMOTE_DIR}/src/Dockerfile`));
  assert.ok(fake.files.has(`${DEFAULT_REMOTE_DIR}/src/package.json`));
  assert.ok(fake.files.has(`${DEFAULT_REMOTE_DIR}/src/server.mjs`));
  assert.ok(fake.files.has(`${DEFAULT_REMOTE_DIR}/src/lib/handler.mjs`));
  const compose = fake.files.get(`${DEFAULT_REMOTE_DIR}/compose.yml`) ?? "";
  assert.ok(compose.includes("context: ./src"));
  assert.ok(compose.includes(`BRIDGE_VERSION: "1.2.18"`));
  assert.ok(compose.includes("steam-calendar-bridge:local-1.2.18"));
  assert.ok(fake.commands.some((command) => command.startsWith(`rm -rf '${DEFAULT_REMOTE_DIR}/src'`)));
  assert.ok(
    fake.commands.some((command) =>
      command.includes(`mkdir -p '${DEFAULT_REMOTE_DIR}/src' '${DEFAULT_REMOTE_DIR}/src/lib'`)
    )
  );
  assert.ok(fake.commands.some((command) => command.includes("docker compose build")));
  assert.ok(!fake.commands.some((command) => command.includes(" pull")));
  await rm(sourceDir, { recursive: true, force: true });
});

test("deploy reports remote build failures", async () => {
  const sourceDir = await makeSourceFixture();
  const fake = makeFakeSession({
    buildCode: 1,
    buildStderr: "\u001b[31mERROR: failed to solve\u001b[0m\nprocess exited",
  });
  const outcome = await deployBridge(
    { ...BASE_CONFIG, mode: "source", bridgeSourceDir: sourceDir },
    { connect: makeConnector(fake).connect, ...HEALTHY_DEPS }
  );
  assert.equal(outcome.ok, false);
  if (outcome.ok) return;
  assert.equal(outcome.code, "build");
  assert.equal(outcome.detail, "ERROR: failed to solve process exited");
  await rm(sourceDir, { recursive: true, force: true });
});

test("auto mode rebuilds from local sources when the registry image is outdated", async () => {
  const sourceDir = await makeSourceFixture();
  const fake = makeFakeSession();
  const lines: string[] = [];
  let healthCalls = 0;
  const outcome = await deployBridge(
    { ...BASE_CONFIG, expectedVersion: "1.2.18", bridgeSourceDir: sourceDir },
    {
      connect: makeConnector(fake).connect,
      checkHealth: async () => {
        healthCalls += 1;
        return healthCalls === 1
          ? { ok: true, version: "1.0.0" }
          : { ok: true, version: "1.2.18" };
      },
      sleep: async () => {},
      onLog: (message: string) => {
        lines.push(message);
      },
    }
  );

  assert.equal(outcome.ok, true);
  if (!outcome.ok) return;
  assert.equal(outcome.mode, "auto");
  assert.equal(outcome.effectiveMode, "source");
  assert.equal(outcome.bridgeVersion, "1.2.18");
  assert.ok(lines.includes("bridge version 1.0.0 is older than the app version 1.2.18"));
  assert.ok(lines.includes("rebuilding the bridge from local sources"));
  assert.ok(fake.commands.some((command) => command.includes("docker compose build")));
  await rm(sourceDir, { recursive: true, force: true });
});

test("auto mode keeps the registry image when its version is current", async () => {
  const fake = makeFakeSession();
  const outcome = await deployBridge(
    { ...BASE_CONFIG, expectedVersion: "1.2.18" },
    {
      connect: makeConnector(fake).connect,
      checkHealth: async () => ({ ok: true, version: "1.2.18" }),
      sleep: async () => {},
    }
  );
  assert.equal(outcome.ok, true);
  if (!outcome.ok) return;
  assert.equal(outcome.effectiveMode, "registry");
  assert.equal(outcome.bridgeVersion, "1.2.18");
  assert.ok(!fake.commands.some((command) => command.includes(" build")));
});

test("auto mode skips the staleness check for unversioned bridges", async () => {
  const fake = makeFakeSession();
  const outcome = await deployBridge(
    { ...BASE_CONFIG, expectedVersion: "1.2.18" },
    {
      connect: makeConnector(fake).connect,
      checkHealth: async () => ({ ok: true, version: "dev" }),
      sleep: async () => {},
    }
  );
  assert.equal(outcome.ok, true);
  if (!outcome.ok) return;
  assert.equal(outcome.effectiveMode, "registry");
  assert.ok(!fake.commands.some((command) => command.includes(" build")));
});

test("disconnect stops the stack and reports errors", async () => {
  const fake = makeFakeSession();
  const disconnectConfig = {
    sshHost: BASE_CONFIG.sshHost,
    sshPort: BASE_CONFIG.sshPort,
    sshUser: BASE_CONFIG.sshUser,
    sshKey: BASE_CONFIG.sshKey,
    remoteDir: DEFAULT_REMOTE_DIR,
    expectedHostKeyFingerprint: "SHA256:stored",
  };

  const ok = await disconnectBridge(disconnectConfig, {
    connect: makeConnector(fake).connect,
  });
  assert.equal(ok.ok, true);
  assert.ok(fake.commands.some((command) => command.includes("down --remove-orphans")));

  const invalid = await disconnectBridge({ ...disconnectConfig, sshHost: "" }, {
    connect: makeConnector(null).connect,
  });
  assert.equal(invalid.ok, false);

  const missingCompose = makeFakeSession({ composePlugin: false, composeLegacy: false });
  const missing = await disconnectBridge(disconnectConfig, {
    connect: makeConnector(missingCompose).connect,
  });
  assert.equal(missing.ok, false);
  if (missing.ok) return;
  assert.equal(missing.code, "compose_missing");
});

test("bridge i18n keys are present in both languages", () => {
  const en = JSON.parse(readFileSync(new URL("../i18n/en.json", import.meta.url), "utf8")) as Record<string, string>;
  const ru = JSON.parse(readFileSync(new URL("../i18n/ru.json", import.meta.url), "utf8")) as Record<string, string>;

  const bridgeKeys = Object.keys(en).filter(
    (key) => key.startsWith("calendar.bridge.") || key.startsWith("settings.bridge.")
  );
  assert.ok(bridgeKeys.length >= 40);

  for (const key of bridgeKeys) {
    assert.equal(typeof en[key], "string", `en missing ${key}`);
    assert.ok(en[key].length > 0, `en empty ${key}`);
    assert.equal(typeof ru[key], "string", `ru missing ${key}`);
    assert.ok(ru[key].length > 0, `ru empty ${key}`);
  }

  for (const key of Object.keys(ru)) {
    if (key.startsWith("calendar.bridge.") || key.startsWith("settings.bridge.")) {
      assert.ok(bridgeKeys.includes(key), `ru-only key ${key}`);
    }
  }
});

test("bridge UI and actions are wired together", () => {
  const menuSource = readFileSync(
    new URL("../components/CalendarSubscriptionMenu.tsx", import.meta.url),
    "utf8",
  );
  const actionsFormsSource = readFileSync(
    new URL("../components/BridgeActionsForms.tsx", import.meta.url),
    "utf8",
  );
  const bridgeStatusSectionSource = readFileSync(
    new URL("../components/bridge-status-section.ts", import.meta.url),
    "utf8",
  );
  const deployFormSource = readFileSync(
    new URL("../components/BridgeDeployForm.tsx", import.meta.url),
    "utf8"
  );
  const calendarPageSource = readFileSync(
    new URL("../app/calendar/page.tsx", import.meta.url),
    "utf8"
  );
  const settingsSource = readFileSync(
    new URL("../app/settings/page.tsx", import.meta.url),
    "utf8"
  );
  const actionsSource = readFileSync(
    new URL("../app/actions/bridge.ts", import.meta.url),
    "utf8"
  );
  const popoverSource = readFileSync(
    new URL("../components/CalendarBridgeStatusPopover.tsx", import.meta.url),
    "utf8"
  );
  const bridgeLibSource = readFileSync(
    new URL("../lib/calendar-bridge.ts", import.meta.url),
    "utf8"
  );
  const bridgeHandlerSource = readFileSync(
    new URL("../bridge/lib/handler.mjs", import.meta.url),
    "utf8"
  );
  const feedActionsSource = readFileSync(
    new URL("../app/actions/calendar-feed.ts", import.meta.url),
    "utf8"
  );
  const sqliteSource = readFileSync(new URL("../lib/sqlite.ts", import.meta.url), "utf8");
  const checkScript = readFileSync(new URL("../scripts/check.sh", import.meta.url), "utf8");
  const packageJson = JSON.parse(
    readFileSync(new URL("../package.json", import.meta.url), "utf8")
  ) as { scripts: Record<string, string> };
  const versionScript = readFileSync(
    new URL("../scripts/release/version.mjs", import.meta.url),
    "utf8"
  );

  assert.ok(actionsFormsSource.includes("syncBridgeNowAction"));
  assert.ok(actionsFormsSource.includes("redeployBridgeAction"));
  assert.ok(actionsFormsSource.includes("disconnectBridgeAction"));
  assert.ok(!menuSource.includes("syncBridgeNowAction"));
  assert.ok(menuSource.includes("BridgeDeployForm"));
  assert.ok(menuSource.includes("calendar.bridge.flash."));

  assert.ok(deployFormSource.includes("deployBridgeAction"));
  assert.ok(deployFormSource.includes("PendingSubmitButton"));
  assert.ok(deployFormSource.includes('name="domain"'));
  assert.ok(deployFormSource.includes('name="sshHost"'));
  assert.ok(deployFormSource.includes('name="sshUser"'));
  assert.ok(deployFormSource.includes('name="sshPort"'));
  assert.ok(deployFormSource.includes('name="sshKey"'));
  assert.ok(deployFormSource.includes('name="remoteDir"'));
  assert.ok(deployFormSource.includes('name="localBuild"'));
  assert.ok(actionsFormsSource.includes('name="localBuild"'));
  assert.ok(!deployFormSource.includes("localBuildHelp"));
  assert.ok(!actionsFormsSource.includes("localBuildHelp"));
  assert.ok(!menuSource.includes("localBuildHelp"));
  assert.ok(popoverSource.includes("versionValue"));
  assert.ok(popoverSource.includes("versionStaleLabel"));
  assert.ok(bridgeStatusSectionSource.includes("calendar.bridge.status.version"));
  assert.ok(bridgeStatusSectionSource.includes("isVersionOlder"));

  assert.ok(calendarPageSource.includes("getBridgeStatus"));
  assert.ok(calendarPageSource.includes("bridgeFlash"));
  assert.ok(calendarPageSource.includes("/f/"));
  assert.ok(!calendarPageSource.includes("fetchBridgeFeedStats"));

  assert.ok(menuSource.includes("bridgeFeedStats"));
  assert.ok(bridgeStatusSectionSource.includes("calendar.bridge.status.googleSync"));
  assert.ok(popoverSource.includes("googleSyncValue"));
  assert.ok(bridgeLibSource.includes("/ingest/stats"));
  assert.ok(bridgeHandlerSource.includes("/ingest/stats"));

  assert.ok(!settingsSource.includes("getBridgeStatus"));
  assert.ok(!settingsSource.includes("settings.bridge."));

  assert.ok(actionsSource.includes("deployBridgeAction"));
  assert.ok(actionsSource.includes("redeployBridgeAction"));
  assert.ok(actionsSource.includes("syncBridgeNowAction"));
  assert.ok(actionsSource.includes("disconnectBridgeAction"));
  assert.ok(actionsSource.includes("saveBridgeDeployment"));
  assert.ok(actionsSource.includes("pushCalendarSnapshot"));
  assert.ok(actionsSource.includes("activeDeploys"));
  assert.ok(actionsSource.includes("deploy_in_progress"));
  assert.ok(actionsSource.includes("getAppVersion"));
  assert.ok(actionsSource.includes("localBuild"));

  assert.ok(feedActionsSource.includes("notifyBridgeRevocation"));
  assert.ok(feedActionsSource.includes("pushCalendarSnapshot"));

  assert.ok(sqliteSource.includes("bridge_deployments"));
  assert.ok(checkScript.includes("test:bridge"));
  assert.ok(packageJson.scripts["test:bridge"]);
  assert.ok(versionScript.includes("bridgePackageJsonPath"));
});