import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const entrypointPath = new URL("../docker/entrypoint.mjs", import.meta.url).pathname;

function runEntrypoint(env: Record<string, string>) {
  const dir = mkdtempSync(path.join(tmpdir(), "sc-entrypoint-"));
  try {
    writeFileSync(path.join(dir, "server.js"), "process.exit(0);\n");
    const result = spawnSync(process.execPath, [entrypointPath], {
      cwd: dir,
      env: {
        ...process.env,
        DB_SQLITE_PATH: path.join(dir, "data", "steam-calendar.sqlite"),
        SESSION_PASSWORD: "test-secret-test-secret-test-secret-1",
        ...env,
      },
      encoding: "utf8",
      timeout: 30000,
    });
    return { stdout: result.stdout ?? "", status: result.status ?? -1 };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("docker stdout warns when AUTH_BASE_URL port differs from the published PUBLIC_PORT", () => {
  // Misconfiguration guard: PORT=8080 published, stale AUTH_BASE_URL on 5000
  // would send Steam login redirects to a port nothing listens on (login loop).
  const { stdout, status } = runEntrypoint({
    AUTH_BASE_URL: "http://localhost:5000",
    PUBLIC_PORT: "8080",
  });
  assert.match(stdout, /WARNING: AUTH_BASE_URL points at port 5000/);
  assert.match(stdout, /publishes port 8080/);
  assert.equal(status, 0, "the warning must not block startup");
});

test("docker stdout stays silent when ports match or AUTH_BASE_URL has no explicit port", () => {
  const matched = runEntrypoint({
    AUTH_BASE_URL: "http://localhost:8080",
    PUBLIC_PORT: "8080",
  });
  assert.ok(!matched.stdout.includes("WARNING"));

  // Reverse-proxy topology: https origin without an explicit port is fine.
  const noPort = runEntrypoint({
    AUTH_BASE_URL: "https://calendar.example.com",
    PUBLIC_PORT: "5000",
  });
  assert.ok(!noPort.stdout.includes("WARNING"));
});

test("launchers pass the published port as PUBLIC_PORT", () => {
  const compose = readFileSync(new URL("../docker-compose.yml", import.meta.url), "utf8");
  assert.match(compose, /PUBLIC_PORT: "\$\{PORT:-5000\}"/);

  const runScript = readFileSync(new URL("../scripts/docker-run.sh", import.meta.url), "utf8");
  assert.match(runScript, /--env "PUBLIC_PORT=\$PORT"/);
});