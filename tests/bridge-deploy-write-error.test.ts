import "./register-test-resolver.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { deployBridge } = await import("../lib/bridge-deploy.ts");

const read = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const source = read("lib/bridge-deploy.ts");

test("H-02: an SFTP write failure rejects instead of resolving", () => {
  // deployBridge writes compose.yml/Caddyfile through session.writeFile and
  // then health-checks whatever container is already running. If a write
  // failure resolves, deploy reports success while the remote compose still
  // carries the OLD ingest key: every later pushCalendarSnapshot gets 401.
  const writeCallback = source.indexOf(
    'sftp.writeFile(remotePath, Buffer.from(content, "utf8"), { mode }, (writeError) => {'
  );
  assert.ok(writeCallback >= 0, "sftp.writeFile callback not found in bridge-deploy.ts");
  const errorBranch = /if \(writeError\)\s*\{([^}]*)\}/.exec(source.slice(writeCallback));
  assert.ok(errorBranch, "writeError branch not found");
  assert.ok(
    /\breject\(/.test(errorBranch[1]),
    "H-02: the writeError branch must reject — resolving silently lets deploy report success with a stale ingest key"
  );
  assert.ok(
    !/\bresolve\(/.test(errorBranch[1]),
    "H-02: the writeError branch must not resolve"
  );
});

test("H-02: the successful write path still chmods and resolves", () => {
  // Side effect: normal writes keep their permissions and resolve.
  assert.ok(source.includes("sftp.chmod(remotePath, mode, () => {"));
  assert.ok(/sftp\.destroy\(\);\s*resolve\(\);/.test(source));
});

test("H-03: every SFTP write destroys its channel", () => {
  // sshd counts every open SFTP session channel against MaxSessions
  // (default 10). A source deploy uploads 11 files, so leaking one channel
  // per write made the 11th open fail with "(SSH) Channel open failure".
  const destroys = (source.match(/sftp\.destroy\(\)/g) ?? []).length;
  assert.equal(destroys, 2, "writeFile must destroy the channel on both the success and the write-error path");
});

const BASE_CONFIG = {
  domain: "bridge.example.duckdns.org",
  sshHost: "203.0.113.10",
  sshPort: 22,
  sshUser: "deploy",
  sshKey: "-----BEGIN OPENSSH PRIVATE KEY-----\nfake\n-----END OPENSSH PRIVATE KEY-----\n",
};

test("H-02: deploy reports failure when a remote write fails", async () => {
  // Behavioral close: a writeFile rejection must surface as
  // { ok: false, code: "remote" } instead of success with a stale ingest key.
  const session = {
    async exec(command: string) {
      if (command.includes("docker compose version")) {
        return { code: 0, stdout: "Docker Compose version v2.29.0", stderr: "" };
      }
      if (command.startsWith("mkdir")) return { code: 0, stdout: "", stderr: "" };
      if (command.includes(" pull")) return { code: 0, stdout: "", stderr: "" };
      if (command.includes(" up -d")) return { code: 0, stdout: "", stderr: "" };
      return { code: 1, stdout: "", stderr: `unexpected command: ${command}` };
    },
    async writeFile() {
      throw new Error("write failed: no space left on device");
    },
    async end() {},
  };
  const outcome = await deployBridge(BASE_CONFIG, {
    connect: async () => ({ session, hostKeyFingerprint: "SHA256:fakefingerprint" }),
    checkHealth: async () => ({ ok: true }),
    sleep: async () => {},
  });
  assert.equal(outcome.ok, false);
  if (outcome.ok) return;
  assert.equal(outcome.code, "remote");
});