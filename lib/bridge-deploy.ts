import "server-only";
import { createHash, randomBytes } from "node:crypto";
import type { Client as Ssh2Client } from "ssh2";
import { proxiedFetch } from "./proxy";

export const DEFAULT_BRIDGE_IMAGE_REPO = "ghcr.io/deathmond1987/steam-calendar-bridge";
export const DEFAULT_REMOTE_DIR = "/opt/steam-calendar-bridge";
export const DEFAULT_IMAGE_TAG = "latest";
export const DEFAULT_SSH_PORT = 22;
export const DEFAULT_BRIDGE_PORT = 3001;

const DOMAIN_RE = /^(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))+$/;
const SSH_USER_RE = /^[A-Za-z0-9_-]{1,64}$/;
const SSH_HOST_RE = /^[A-Za-z0-9._:-]{1,253}$/;
const IMAGE_REPO_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*(\/[A-Za-z0-9._-]+)*$/;
const REMOTE_DIR_RE = /^\/?[A-Za-z0-9_~.+-][A-Za-z0-9_~./+-]*$/;
const IMAGE_TAG_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

export type BridgeDeployErrorCode =
  | "invalid_domain"
  | "invalid_ssh_host"
  | "invalid_ssh_user"
  | "invalid_port"
  | "invalid_dir"
  | "invalid_image"
  | "connect"
  | "auth"
  | "host_key"
  | "compose_missing"
  | "remote"
  | "pull"
  | "up"
  | "health";

export interface BridgeSshSession {
  exec(command: string): Promise<{ code: number; stdout: string; stderr: string }>;
  writeFile(remotePath: string, content: string, mode?: number): Promise<void>;
  end(): Promise<void>;
}

export interface SshConnectOptions {
  host: string;
  port: number;
  username: string;
  privateKey: string;
  expectedHostKeyFingerprint?: string;
}

export interface SshConnectResult {
  session: BridgeSshSession;
  hostKeyFingerprint: string;
}

export type SshConnector = (options: SshConnectOptions) => Promise<SshConnectResult>;
export type HealthChecker = (url: string) => Promise<boolean>;
export type Sleeper = (ms: number) => Promise<void>;

export interface BridgeDeployConfig {
  domain: string;
  sshHost: string;
  sshPort: number;
  sshUser: string;
  sshKey: string;
  remoteDir?: string;
  imageRepo?: string;
  imageTag?: string;
  ingestKey?: string;
  expectedHostKeyFingerprint?: string;
}

export type BridgeDeployOutcome =
  | {
      ok: true;
      domain: string;
      bridgeUrl: string;
      remoteDir: string;
      imageRepo: string;
      imageTag: string;
      ingestKey: string;
      hostKeyFingerprint: string;
    }
  | { ok: false; code: BridgeDeployErrorCode; detail?: string };

export interface BridgeDisconnectOutcome {
  ok: boolean;
  code?:
    | Exclude<BridgeDeployErrorCode, "pull" | "up" | "health">
    | "remote";
  detail?: string;
}

export function generateIngestKey(): string {
  return randomBytes(24).toString("base64url");
}

export function normalizeBridgeDomain(raw: string | null | undefined): string | undefined {
  let value = String(raw ?? "").trim().toLowerCase();
  value = value.replace(/^https?:\/\//, "");
  value = value.split("/")[0];
  value = value.split(":")[0];
  value = value.replace(/\.$/, "");
  if (!value || value.length > 253 || !DOMAIN_RE.test(value)) return undefined;
  return value;
}

export function normalizeSshHost(raw: string | null | undefined): string | undefined {
  const value = String(raw ?? "").trim();
  if (!value || !SSH_HOST_RE.test(value)) return undefined;
  return value;
}

export function normalizeSshUser(raw: string | null | undefined): string | undefined {
  const value = String(raw ?? "").trim();
  if (!value || !SSH_USER_RE.test(value)) return undefined;
  return value;
}

export function normalizeSshPort(raw: string | number | null | undefined): number | undefined {
  const value = typeof raw === "number" ? raw : Number.parseInt(String(raw ?? "").trim(), 10);
  if (!Number.isInteger(value) || value < 1 || value > 65535) return undefined;
  return value;
}

export function normalizeRemoteDir(raw: string | null | undefined): string | undefined {
  const value = String(raw ?? "").trim();
  if (!value) return DEFAULT_REMOTE_DIR;
  if (!REMOTE_DIR_RE.test(value) || value.includes("..")) return undefined;
  if (!value.startsWith("/") && !value.startsWith("~") && !value.startsWith(".")) return undefined;
  return value.replace(/\/+$/, "");
}

export function normalizeImageTag(raw: string | null | undefined): string | undefined {
  const value = String(raw ?? "").trim();
  if (!value) return DEFAULT_IMAGE_TAG;
  if (!IMAGE_TAG_RE.test(value)) return undefined;
  return value;
}

export function bridgeImageRef(imageRepo: string, imageTag: string): string {
  return `${imageRepo}:${imageTag}`;
}

export function formatHostKeyFingerprint(key: Buffer): string {
  return `SHA256:${createHash("sha256").update(key).digest("base64").replace(/=+$/, "")}`;
}

const ANSI_ESCAPE_RE = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*[A-Za-z]`, "g");

export function sanitizeRemoteDetail(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const withoutAnsi = raw.replace(ANSI_ESCAPE_RE, "");
  const singleLine = withoutAnsi.replace(/\s+/g, " ").trim();
  if (!singleLine) return undefined;
  return singleLine.slice(0, 300);
}

export function buildRemoteCompose(input: {
  imageRef: string;
  ingestKey: string;
  domain: string;
  bridgeVersion?: string;
}): string {
  const { imageRef, ingestKey, domain, bridgeVersion } = input;
  return `# Managed by Steam Calendar — do not edit manually.
services:
  bridge:
    image: "${imageRef}"
    restart: unless-stopped
    environment:
      BRIDGE_INGEST_KEYS: "${ingestKey}"${bridgeVersion ? `\n      BRIDGE_VERSION: "${bridgeVersion}"` : ""}
    volumes:
      - bridge_data:/app/data
    healthcheck:
      test: ["CMD", "node", "-e", "fetch('http://127.0.0.1:${DEFAULT_BRIDGE_PORT}/healthz').then((r)=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
      interval: 30s
      timeout: 5s
      retries: 3
      start_period: 10s

  caddy:
    image: "caddy:2-alpine"
    restart: unless-stopped
    ports:
      - "80:80"
      - "443:443"
    environment:
      BRIDGE_DOMAIN: "${domain}"
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - caddy_data:/data
      - caddy_config:/config
    depends_on:
      - bridge

volumes:
  bridge_data:
  caddy_data:
  caddy_config:
`;
}

export function buildRemoteCaddyfile(domain: string): string {
  return `${domain} {
\tencode gzip
\treverse_proxy bridge:${DEFAULT_BRIDGE_PORT}
}
`;
}

export function defaultImageRepo(): string {
  return process.env.BRIDGE_IMAGE_REPO || DEFAULT_BRIDGE_IMAGE_REPO;
}

export function defaultImageTag(): string {
  return process.env.BRIDGE_IMAGE_TAG || DEFAULT_IMAGE_TAG;
}

async function connectWithSsh2(options: SshConnectOptions): Promise<SshConnectResult> {
  const { Client } = await import("ssh2");

  let observedFingerprint: string | undefined;
  let hostKeyMismatch = false;

  return new Promise<SshConnectResult>((resolve, reject) => {
    const conn = new Client();
    let settled = false;

    const fail = (code: BridgeDeployErrorCode, detail?: string) => {
      if (settled) return;
      settled = true;
      conn.end();
      const error = new Error(detail || code) as Error & { bridgeCode?: BridgeDeployErrorCode };
      error.bridgeCode = code;
      reject(error);
    };

    conn.on("keyboard-interactive", () => undefined);
    conn.on("error", (error: Error & { level?: string; bridgeCode?: BridgeDeployErrorCode }) => {
      if (hostKeyMismatch) {
        fail("host_key", "Host key does not match the stored fingerprint");
        return;
      }
      if (error.level === "client-auth") {
        fail("auth", sanitizeRemoteDetail(error.message));
        return;
      }
      fail("connect", sanitizeRemoteDetail(error.message));
    });

    conn.connect({
      host: options.host,
      port: options.port,
      username: options.username,
      privateKey: options.privateKey,
      readyTimeout: 20_000,
      keepaliveInterval: 15_000,
      hostVerifier: (key: Buffer) => {
        const fingerprint = formatHostKeyFingerprint(key);
        observedFingerprint = fingerprint;
        if (options.expectedHostKeyFingerprint && fingerprint !== options.expectedHostKeyFingerprint) {
          hostKeyMismatch = true;
          return false;
        }
        return true;
      },
    });

    conn.on("ready", () => {
      if (settled) return;
      settled = true;
      resolve({
        session: createSsh2Session(conn),
        hostKeyFingerprint: observedFingerprint ?? "",
      });
    });
  });
}

function createSsh2Session(conn: Ssh2Client): BridgeSshSession {
  return {
    exec(command: string) {
      return new Promise((resolve, reject) => {
        conn.exec(command, (error, stream) => {
          if (error) {
            reject(error);
            return;
          }
          let stdout = "";
          let stderr = "";
          stream.on("data", (chunk: Buffer) => {
            stdout += chunk.toString("utf8");
          });
          stream.stderr?.on("data", (chunk: Buffer) => {
            stderr += chunk.toString("utf8");
          });
          stream.on("close", (code: number | null) => {
            resolve({ code: code ?? -1, stdout: stdout.trim(), stderr: stderr.trim() });
          });
          stream.on("error", (streamError: Error) => reject(streamError));
        });
      });
    },
    writeFile(remotePath: string, content: string, mode = 0o600) {
      return new Promise((resolve, reject) => {
        conn.sftp((error, sftp) => {
          if (error) {
            reject(error);
            return;
          }
          sftp.writeFile(remotePath, Buffer.from(content, "utf8"), { mode }, (writeError) => {
            if (writeError) {
              sftp.chmod(remotePath, mode, () => resolve());
              return;
            }
            sftp.chmod(remotePath, mode, () => resolve());
          });
        });
      });
    },
    end() {
      return new Promise((resolve) => {
        conn.end();
        resolve();
      });
    },
  };
}

async function defaultHealthCheck(url: string): Promise<boolean> {
  try {
    const response = await proxiedFetch(url, { signal: AbortSignal.timeout(8_000) });
    if (!response.ok) return false;
    const body = (await response.json()) as { ok?: boolean };
    return body.ok === true;
  } catch {
    return false;
  }
}

const defaultSleep: Sleeper = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function withSessionLogging(
  session: BridgeSshSession,
  emit: (message: string) => void
): BridgeSshSession {
  return {
    exec: async (command: string) => {
      emit(`$ ${command}`);
      const result = await session.exec(command);
      if (result.code !== 0) {
        const detail = sanitizeRemoteDetail(result.stderr || result.stdout);
        emit(`! exit ${result.code}${detail ? `: ${detail}` : ""}`);
      }
      return result;
    },
    writeFile: async (remotePath: string, content: string, mode?: number) => {
      emit(`write ${remotePath}`);
      await session.writeFile(remotePath, content, mode);
    },
    end: () => session.end(),
  };
}

export interface BridgeDeployDeps {
  connect?: SshConnector;
  checkHealth?: HealthChecker;
  sleep?: Sleeper;
  healthAttempts?: number;
  healthIntervalMs?: number;
  onLog?: (message: string) => void;
}

export async function deployBridge(
  config: BridgeDeployConfig,
  deps: BridgeDeployDeps = {}
): Promise<BridgeDeployOutcome> {
  const domain = normalizeBridgeDomain(config.domain);
  if (!domain) return { ok: false, code: "invalid_domain" };

  const sshHost = normalizeSshHost(config.sshHost);
  if (!sshHost) return { ok: false, code: "invalid_ssh_host" };

  const sshUser = normalizeSshUser(config.sshUser);
  if (!sshUser) return { ok: false, code: "invalid_ssh_user" };

  const sshPort = normalizeSshPort(config.sshPort);
  if (!sshPort) return { ok: false, code: "invalid_port" };

  const remoteDir = normalizeRemoteDir(config.remoteDir);
  if (!remoteDir) return { ok: false, code: "invalid_dir" };

  const imageRepo = String(config.imageRepo ?? defaultImageRepo()).trim();
  if (!imageRepo || !IMAGE_REPO_RE.test(imageRepo)) return { ok: false, code: "invalid_image" };

  const imageTag = normalizeImageTag(config.imageTag ?? defaultImageTag());
  if (!imageTag) return { ok: false, code: "invalid_image" };

  const ingestKey = config.ingestKey?.trim() || generateIngestKey();
  const bridgeUrl = `https://${domain}`;
  const imageRef = bridgeImageRef(imageRepo, imageTag);

  const connect = deps.connect ?? connectWithSsh2;
  const checkHealth = deps.checkHealth ?? defaultHealthCheck;
  const sleep = deps.sleep ?? defaultSleep;
  const healthAttempts = deps.healthAttempts ?? 15;
  const healthIntervalMs = deps.healthIntervalMs ?? 5_000;
  const emit = deps.onLog ?? (() => undefined);

  emit(`ssh ${sshUser}@${sshHost}:${sshPort}`);
  emit(`image ${imageRef}`);

  let connected: SshConnectResult;
  try {
    connected = await connect({
      host: sshHost,
      port: sshPort,
      username: sshUser,
      privateKey: config.sshKey,
      expectedHostKeyFingerprint: config.expectedHostKeyFingerprint,
    });
  } catch (error) {
    const code = (error as { bridgeCode?: BridgeDeployErrorCode }).bridgeCode;
    emit(`ssh connection failed (${code ?? "connect"})`);
    if (code === "auth") return { ok: false, code: "auth", detail: sanitizeRemoteDetail((error as Error).message) };
    if (code === "host_key") return { ok: false, code: "host_key" };
    return { ok: false, code: "connect", detail: sanitizeRemoteDetail((error as Error).message) };
  }

  const session = connected.session;
  emit(`ssh connected (fingerprint ${connected.hostKeyFingerprint})`);
  const logged = withSessionLogging(session, emit);
  try {
    const composeCmd = await detectComposeCommand(logged);
    emit(composeCmd ? `compose: ${composeCmd}` : "compose: not found");
    if (!composeCmd) {
      return {
        ok: false,
        code: "compose_missing",
        detail: "Neither `docker compose` nor `docker-compose` responded on the remote host",
      };
    }

    const dirArg = `'${remoteDir}'`;
    const mkdir = await logged.exec(`mkdir -p ${dirArg}`);
    if (mkdir.code !== 0) {
      return { ok: false, code: "remote", detail: sanitizeRemoteDetail(mkdir.stderr || mkdir.stdout) };
    }

    await logged.writeFile(`${remoteDir}/compose.yml`, buildRemoteCompose({
      imageRef,
      ingestKey,
      domain,
      bridgeVersion: imageTag,
    }));
    await logged.writeFile(`${remoteDir}/Caddyfile`, buildRemoteCaddyfile(domain));

    const pull = await logged.exec(`cd ${dirArg} && ${composeCmd} pull`);
    if (pull.code !== 0) {
      return { ok: false, code: "pull", detail: sanitizeRemoteDetail(pull.stderr || pull.stdout) };
    }

    const up = await logged.exec(`cd ${dirArg} && ${composeCmd} up -d --remove-orphans`);
    if (up.code !== 0) {
      return { ok: false, code: "up", detail: sanitizeRemoteDetail(up.stderr || up.stdout) };
    }

    for (let attempt = 0; attempt < healthAttempts; attempt += 1) {
      emit(`health: attempt ${attempt + 1}/${healthAttempts} ${bridgeUrl}/healthz`);
      if (await checkHealth(`${bridgeUrl}/healthz`)) {
        emit("health: ok");
        return {
          ok: true,
          domain,
          bridgeUrl,
          remoteDir,
          imageRepo,
          imageTag,
          ingestKey,
          hostKeyFingerprint: connected.hostKeyFingerprint,
        };
      }
      if (attempt < healthAttempts - 1) await sleep(healthIntervalMs);
    }

    emit(`health: failed after ${healthAttempts} attempts`);
    return {
      ok: false,
      code: "health",
      detail: `${bridgeUrl}/healthz did not become healthy in time`,
    };
  } catch (error) {
    return { ok: false, code: "remote", detail: sanitizeRemoteDetail((error as Error).message) };
  } finally {
    await session.end().catch(() => undefined);
  }
}

export async function disconnectBridge(
  config: {
    sshHost: string;
    sshPort: number;
    sshUser: string;
    sshKey: string;
    remoteDir: string;
    expectedHostKeyFingerprint?: string;
  },
  deps: { connect?: SshConnector; onLog?: (message: string) => void } = {}
): Promise<BridgeDisconnectOutcome> {
  const sshHost = normalizeSshHost(config.sshHost);
  const sshUser = normalizeSshUser(config.sshUser);
  const sshPort = normalizeSshPort(config.sshPort);
  const remoteDir = normalizeRemoteDir(config.remoteDir);
  if (!sshHost || !sshUser || !sshPort || !remoteDir) {
    return { ok: false, code: "remote", detail: "Stored SSH configuration is incomplete" };
  }

  const connect = deps.connect ?? connectWithSsh2;
  const emit = deps.onLog ?? (() => undefined);
  let connected: SshConnectResult;
  try {
    connected = await connect({
      host: sshHost,
      port: sshPort,
      username: sshUser,
      privateKey: config.sshKey,
      expectedHostKeyFingerprint: config.expectedHostKeyFingerprint,
    });
  } catch (error) {
    const code = (error as { bridgeCode?: BridgeDeployErrorCode }).bridgeCode;
    emit(`ssh connection failed (${code ?? "connect"})`);
    if (code === "auth") return { ok: false, code: "auth" };
    if (code === "host_key") return { ok: false, code: "host_key" };
    return { ok: false, code: "connect" };
  }

  const session = connected.session;
  emit(`ssh connected (fingerprint ${connected.hostKeyFingerprint})`);
  const logged = withSessionLogging(session, emit);
  try {
    const composeCmd = await detectComposeCommand(logged);
    emit(composeCmd ? `compose: ${composeCmd}` : "compose: not found");
    if (!composeCmd) return { ok: false, code: "compose_missing" as const };

    const down = await logged.exec(`cd '${remoteDir}' && ${composeCmd} down --remove-orphans`);
    if (down.code !== 0) {
      return { ok: false, code: "remote", detail: sanitizeRemoteDetail(down.stderr || down.stdout) };
    }
    return { ok: true };
  } catch (error) {
    return { ok: false, code: "remote", detail: sanitizeRemoteDetail((error as Error).message) };
  } finally {
    await session.end().catch(() => undefined);
  }
}

async function detectComposeCommand(session: BridgeSshSession): Promise<string | undefined> {
  const plugin = await session.exec("docker compose version");
  if (plugin.code === 0) return "docker compose";
  const legacy = await session.exec("docker-compose --version");
  if (legacy.code === 0) return "docker-compose";
  return undefined;
}