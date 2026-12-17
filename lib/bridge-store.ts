import "server-only";
import { cache } from "react";
import { decryptString, encryptString } from "./auth-store";
import { getStatementRow, prepare, runStatement, withTransaction } from "./sqlite";
import { normalizeBridgeUrl } from "./bridge-url";

const GET_DEPLOYMENT_SQL = `SELECT bridge_url, key_cipher, ssh_host, ssh_port, ssh_user,
  ssh_key_cipher, host_key_fingerprint, remote_dir, image_tag, deployed_at,
  last_hash, last_push_at, last_error
  FROM bridge_deployments
  WHERE steam_id = ?`;

const UPSERT_DEPLOYMENT_SQL = `INSERT INTO bridge_deployments (
    steam_id, bridge_url, key_cipher, ssh_host, ssh_port, ssh_user, ssh_key_cipher,
    host_key_fingerprint, remote_dir, image_tag, deployed_at, last_hash, last_push_at, last_error
  )
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL)
  ON CONFLICT(steam_id) DO UPDATE SET
    bridge_url = excluded.bridge_url,
    key_cipher = excluded.key_cipher,
    ssh_host = excluded.ssh_host,
    ssh_port = excluded.ssh_port,
    ssh_user = excluded.ssh_user,
    ssh_key_cipher = excluded.ssh_key_cipher,
    host_key_fingerprint = excluded.host_key_fingerprint,
    remote_dir = excluded.remote_dir,
    image_tag = excluded.image_tag,
    deployed_at = excluded.deployed_at,
    last_hash = NULL,
    last_push_at = NULL,
    last_error = NULL`;

const UPDATE_PUSH_STATE_SQL = `UPDATE bridge_deployments
  SET last_hash = ?, last_push_at = ?, last_error = ?
  WHERE steam_id = ?`;

const DELETE_DEPLOYMENT_SQL = "DELETE FROM bridge_deployments WHERE steam_id = ?";

const LIST_DEPLOYMENT_STEAM_IDS_SQL =
  "SELECT steam_id FROM bridge_deployments ORDER BY steam_id";

const INSERT_BRIDGE_EVENT_SQL =
  "INSERT INTO bridge_events (steam_id, created_at, message) VALUES (?, ?, ?)";

const PRUNE_BRIDGE_EVENTS_SQL = `DELETE FROM bridge_events
  WHERE steam_id = ? AND id NOT IN (
    SELECT id FROM bridge_events WHERE steam_id = ? ORDER BY id DESC LIMIT 200
  )`;

const SELECT_BRIDGE_EVENTS_SQL = `SELECT id, created_at, message FROM bridge_events
  WHERE steam_id = ? ORDER BY id DESC LIMIT ?`;

export interface BridgeDeploymentInput {
  steamId: string;
  bridgeUrl: string;
  ingestKey: string;
  sshHost: string;
  sshPort: number;
  sshUser: string;
  sshKey: string;
  hostKeyFingerprint?: string;
  remoteDir: string;
  imageTag: string;
}

export interface BridgeDeployment extends BridgeDeploymentInput {
  deployedAt: number;
  lastHash?: string;
  lastPushAt?: number;
  lastError?: string;
}

export interface BridgeStatus {
  configured: boolean;
  bridgeUrl?: string;
  domain?: string;
  sshHost?: string;
  sshPort?: number;
  sshUser?: string;
  remoteDir?: string;
  imageTag?: string;
  deployedAt?: number;
  lastPushAt?: number;
  lastError?: string;
}

interface BridgeDeploymentRow {
  bridge_url?: string;
  key_cipher?: string;
  ssh_host?: string;
  ssh_port?: number;
  ssh_user?: string;
  ssh_key_cipher?: string;
  host_key_fingerprint?: string | null;
  remote_dir?: string;
  image_tag?: string;
  deployed_at?: number;
  last_hash?: string | null;
  last_push_at?: number | null;
  last_error?: string | null;
}

export interface BridgeEvent {
  id?: number;
  createdAt: number;
  message: string;
}

interface BridgeEventRow {
  id?: number;
  created_at?: number;
  message?: string;
}

export async function appendBridgeEvents(steamId: string, events: BridgeEvent[]): Promise<boolean> {
  if (!events.length) return true;
  return (
    (await withTransaction((db) => {
      const insert = db.prepare(INSERT_BRIDGE_EVENT_SQL);
      for (const event of events) {
        insert.run(steamId, event.createdAt, event.message);
      }
      db.prepare(PRUNE_BRIDGE_EVENTS_SQL).run(steamId, steamId);
      return true;
    })) ?? false
  );
}

export async function getBridgeEvents(steamId: string, limit = 25): Promise<BridgeEvent[]> {
  const statement = await prepare(SELECT_BRIDGE_EVENTS_SQL);
  if (!statement) return [];
  try {
    const rows = statement.all(steamId, limit) as BridgeEventRow[];
    return rows
      .filter((row) => typeof row.message === "string")
      .map((row) => ({ id: row.id ?? 0, createdAt: row.created_at ?? 0, message: row.message as string }))
      .reverse();
  } catch {
    return [];
  }
}

export const getBridgeDeployment = cache(async (steamId: string): Promise<BridgeDeployment | undefined> => {
  const row = await getStatementRow<BridgeDeploymentRow>(GET_DEPLOYMENT_SQL, steamId);
  if (!row?.bridge_url || !row.key_cipher || !row.ssh_key_cipher) return undefined;

  const [ingestKey, sshKey] = await Promise.all([
    decryptString(row.key_cipher),
    decryptString(row.ssh_key_cipher),
  ]);
  if (!ingestKey || !sshKey) return undefined;

  return {
    steamId,
    bridgeUrl: row.bridge_url,
    ingestKey,
    sshHost: row.ssh_host ?? "",
    sshPort: row.ssh_port ?? 22,
    sshUser: row.ssh_user ?? "",
    sshKey,
    hostKeyFingerprint: row.host_key_fingerprint ?? undefined,
    remoteDir: row.remote_dir ?? "",
    imageTag: row.image_tag ?? "latest",
    deployedAt: row.deployed_at ?? 0,
    lastHash: row.last_hash ?? undefined,
    lastPushAt: row.last_push_at ?? undefined,
    lastError: row.last_error ?? undefined,
  };
});

export async function getBridgeStatus(steamId: string): Promise<BridgeStatus> {
  const deployment = await getBridgeDeployment(steamId);
  if (!deployment) return { configured: false };

  let domain: string | undefined;
  try {
    domain = new URL(deployment.bridgeUrl).hostname;
  } catch {
    domain = undefined;
  }

  return {
    configured: true,
    bridgeUrl: deployment.bridgeUrl,
    domain,
    sshHost: deployment.sshHost,
    sshPort: deployment.sshPort,
    sshUser: deployment.sshUser,
    remoteDir: deployment.remoteDir,
    imageTag: deployment.imageTag,
    deployedAt: deployment.deployedAt,
    lastPushAt: deployment.lastPushAt,
    lastError: deployment.lastError,
  };
}

export async function saveBridgeDeployment(input: BridgeDeploymentInput): Promise<boolean> {
  const [keyCipher, sshKeyCipher] = await Promise.all([
    encryptString(input.ingestKey),
    encryptString(input.sshKey),
  ]);

  return runStatement(
    UPSERT_DEPLOYMENT_SQL,
    input.steamId,
    normalizeBridgeUrl(input.bridgeUrl),
    keyCipher,
    input.sshHost,
    input.sshPort,
    input.sshUser,
    sshKeyCipher,
    input.hostKeyFingerprint ?? null,
    input.remoteDir,
    input.imageTag,
    Date.now()
  );
}

export async function updateBridgePushState(
  steamId: string,
  state: { lastHash?: string; lastPushAt?: number; lastError?: string }
): Promise<boolean> {
  const existing = await getStatementRow<{
    last_hash?: string | null;
    last_push_at?: number | null;
  }>("SELECT last_hash, last_push_at FROM bridge_deployments WHERE steam_id = ?", steamId);
  if (!existing) return false;

  return runStatement(
    UPDATE_PUSH_STATE_SQL,
    state.lastHash !== undefined ? state.lastHash : (existing.last_hash ?? null),
    state.lastPushAt !== undefined ? state.lastPushAt : (existing.last_push_at ?? null),
    state.lastError ?? null,
    steamId
  );
}

export async function deleteBridgeDeployment(steamId: string): Promise<boolean> {
  return runStatement(DELETE_DEPLOYMENT_SQL, steamId);
}

export async function listBridgeDeploymentSteamIds(): Promise<string[]> {
  const statement = await prepare(LIST_DEPLOYMENT_STEAM_IDS_SQL);
  if (!statement) return [];
  try {
    const rows = statement.all() as Array<{ steam_id?: string }>;
    return rows
      .map((row) => row.steam_id)
      .filter((steamId): steamId is string => typeof steamId === "string" && steamId.length > 0);
  } catch {
    return [];
  }
}