"use server";

import { redirect } from "next/navigation";
import {
  createCalendarFeedToken,
  getCalendarFeedToken,
} from "@/lib/auth-store";
import {
  deployBridge,
  disconnectBridge,
  normalizeBridgeDomain,
  normalizeRemoteDir,
  normalizeSshHost,
  normalizeSshPort,
  normalizeSshUser,
} from "@/lib/bridge-deploy";
import { pushCalendarSnapshot } from "@/lib/calendar-bridge";
import {
  appendBridgeEvents,
  deleteBridgeDeployment,
  getBridgeDeployment,
  saveBridgeDeployment,
} from "@/lib/bridge-store";
import { logDebug } from "@/lib/debug";
import { parseView } from "@/lib/display-mode";
import { runWithProxyContext } from "@/lib/proxy";
import { requireSteamSession } from "@/lib/session";

function monthFromFormData(formData: FormData): string | undefined {
  const raw = formData.get("month");
  if (typeof raw !== "string" || !/^\d{4}-\d{2}$/.test(raw)) return undefined;
  const month = Number(raw.slice(5, 7));
  return month >= 1 && month <= 12 ? raw : undefined;
}

function viewFromFormData(formData: FormData): string {
  return parseView(stringField(formData, "view")) ?? "grid";
}

function redirectBridge(status: string, formData?: FormData): never {
  const params = new URLSearchParams({ bridge: status });
  const month = formData ? monthFromFormData(formData) : undefined;
  if (month) params.set("month", month);
  if (formData) params.set("view", viewFromFormData(formData));
  redirect(`/calendar?${params.toString()}`);
}

function stringField(formData: FormData, name: string): string | undefined {
  const value = formData.get(name);
  return typeof value === "string" ? value : undefined;
}

function firstInvalidCode(values: Array<string | undefined>): string | undefined {
  return values.find((value) => value === undefined) ? "invalid_input" : undefined;
}

function createBridgeLogger(steamId: string): {
  onLog: (message: string) => void;
  drain: () => Promise<void>;
} {
  const lines: Array<{ createdAt: number; message: string }> = [];
  return {
    onLog: (message: string) => {
      lines.push({ createdAt: Date.now(), message });
      logDebug("bridge.log", { steamId, message });
    },
    drain: async () => {
      if (!lines.length) return;
      const batch = lines.splice(0, lines.length);
      await appendBridgeEvents(steamId, batch);
    },
  };
}

const activeDeploys = new Set<string>();

export async function deployBridgeAction(formData: FormData): Promise<void> {
  const session = await requireSteamSession();
  if (!session) {
    logDebug("bridge.deploy.session_missing");
    redirect("/auth/login");
  }

  if (activeDeploys.has(session.steamId)) {
    logDebug("bridge.deploy.in_progress");
    redirectBridge("deploy_in_progress", formData);
  }
  activeDeploys.add(session.steamId);
  try {
    await runDeployBridgeAction(session.steamId, session.proxyUrl, formData);
  } finally {
    activeDeploys.delete(session.steamId);
  }
}

async function runDeployBridgeAction(
  steamId: string,
  proxyUrl: string | undefined,
  formData: FormData
): Promise<void> {
  const domain = normalizeBridgeDomain(stringField(formData, "domain"));
  const sshHost = normalizeSshHost(stringField(formData, "sshHost"));
  const sshUser = normalizeSshUser(stringField(formData, "sshUser"));
  const sshPort = normalizeSshPort(stringField(formData, "sshPort")) ?? 22;
  const sshKey = String(stringField(formData, "sshKey") ?? "").trim();
  const remoteDir = normalizeRemoteDir(stringField(formData, "remoteDir"));
  const logger = createBridgeLogger(steamId);

  const invalid = firstInvalidCode([domain, sshHost, sshUser, sshKey || undefined, remoteDir]);
  if (invalid || !sshKey) {
    logDebug("bridge.deploy.invalid_input");
    logger.onLog("deploy stopped: invalid input");
    await logger.drain();
    redirectBridge(invalid ?? "invalid_input", formData);
  }
  if (!domain || !sshHost || !sshUser || !remoteDir) {
    redirectBridge("invalid_input", formData);
  }

  const existing = await getBridgeDeployment(steamId);
  const outcome = await runWithProxyContext(proxyUrl, () =>
    deployBridge(
      {
        domain,
        sshHost,
        sshPort,
        sshUser,
        sshKey,
        remoteDir,
        expectedHostKeyFingerprint: existing?.hostKeyFingerprint,
      },
      { onLog: logger.onLog }
    )
  );

  if (!outcome.ok) {
    logDebug("bridge.deploy_failed", { code: outcome.code, detail: outcome.detail });
    logger.onLog(`deploy failed (${outcome.code})${outcome.detail ? `: ${outcome.detail}` : ""}`);
    await logger.drain();
    redirectBridge(outcome.code, formData);
  }

  const saved = await saveBridgeDeployment({
    steamId: steamId,
    bridgeUrl: outcome.bridgeUrl,
    ingestKey: outcome.ingestKey,
    sshHost,
    sshPort,
    sshUser,
    sshKey,
    hostKeyFingerprint: outcome.hostKeyFingerprint,
    remoteDir: outcome.remoteDir,
    imageTag: outcome.imageTag,
  });
  if (!saved) {
    logDebug("bridge.deploy.save_failed");
    logger.onLog("deploy failed (save_failed): could not store bridge settings");
    await logger.drain();
    redirectBridge("save_failed", formData);
  }

  let feedToken = await getCalendarFeedToken(steamId);
  if (!feedToken) {
    feedToken = await createCalendarFeedToken(steamId);
  }
  if (feedToken) {
    const push = await pushCalendarSnapshot(steamId, { force: true });
    logDebug("bridge.deploy.initial_push", { pushed: push.pushed, reason: push.reason });
    logger.onLog(`initial push: ${push.pushed ? "ok" : push.reason}`);
  }

  logger.onLog(`deploy ok: ${outcome.bridgeUrl}`);
  logDebug("bridge.deployed", { domain });
  await logger.drain();
  redirectBridge("deployed", formData);
}

export async function redeployBridgeAction(formData: FormData): Promise<void> {
  const session = await requireSteamSession();
  if (!session) {
    logDebug("bridge.redeploy.session_missing");
    redirect("/auth/login");
  }

  if (activeDeploys.has(session.steamId)) {
    logDebug("bridge.redeploy.in_progress");
    redirectBridge("deploy_in_progress", formData);
  }
  activeDeploys.add(session.steamId);
  try {
    await runRedeployBridgeAction(session.steamId, session.proxyUrl, formData);
  } finally {
    activeDeploys.delete(session.steamId);
  }
}

async function runRedeployBridgeAction(
  steamId: string,
  proxyUrl: string | undefined,
  formData: FormData
): Promise<void> {
  const logger = createBridgeLogger(steamId);
  const deployment = await getBridgeDeployment(steamId);
  if (!deployment) {
    redirectBridge("not_configured", formData);
  }

  let domain: string | undefined;
  try {
    domain = new URL(deployment.bridgeUrl).hostname;
  } catch {
    domain = undefined;
  }
  if (!domain) {
    logDebug("bridge.redeploy.invalid_stored_url");
    logger.onLog("redeploy stopped: stored bridge URL is invalid");
    await logger.drain();
    redirectBridge("not_configured", formData);
  }

  const outcome = await runWithProxyContext(proxyUrl, () =>
    deployBridge(
      {
        domain,
        sshHost: deployment.sshHost,
        sshPort: deployment.sshPort,
        sshUser: deployment.sshUser,
        sshKey: deployment.sshKey,
        remoteDir: deployment.remoteDir,
        imageTag: deployment.imageTag,
        ingestKey: deployment.ingestKey,
        expectedHostKeyFingerprint: deployment.hostKeyFingerprint,
      },
      { onLog: logger.onLog }
    )
  );

  if (!outcome.ok) {
    logDebug("bridge.redeploy_failed", { code: outcome.code, detail: outcome.detail });
    logger.onLog(`redeploy failed (${outcome.code})${outcome.detail ? `: ${outcome.detail}` : ""}`);
    await logger.drain();
    redirectBridge(outcome.code, formData);
  }

  const saved = await saveBridgeDeployment({
    steamId,
    bridgeUrl: deployment.bridgeUrl,
    ingestKey: deployment.ingestKey,
    sshHost: deployment.sshHost,
    sshPort: deployment.sshPort,
    sshUser: deployment.sshUser,
    sshKey: deployment.sshKey,
    hostKeyFingerprint: outcome.hostKeyFingerprint,
    remoteDir: outcome.remoteDir,
    imageTag: outcome.imageTag,
  });
  if (!saved) {
    logDebug("bridge.redeploy.save_failed");
    logger.onLog("redeploy failed (save_failed): could not store bridge settings");
    await logger.drain();
    redirectBridge("save_failed", formData);
  }

  const push = await pushCalendarSnapshot(steamId, { force: true });
  logDebug("bridge.redeploy.done", { pushed: push.pushed, reason: push.reason });
  logger.onLog(`redeploy ok: ${outcome.bridgeUrl}`);
  logger.onLog(`feed push: ${push.pushed ? "ok" : push.reason}`);
  await logger.drain();
  redirectBridge("redeployed", formData);
}

export async function syncBridgeNowAction(formData: FormData): Promise<void> {
  const session = await requireSteamSession();
  if (!session) {
    logDebug("bridge.sync.session_missing");
    redirect("/auth/login");
  }

  const deployment = await getBridgeDeployment(session.steamId);
  if (!deployment) {
    redirectBridge("not_configured", formData);
  }

  const logger = createBridgeLogger(session.steamId);
  const push = await pushCalendarSnapshot(session.steamId, { force: true });
  logger.onLog(`sync: ${push.pushed ? "ok" : push.reason}${push.detail ? `: ${push.detail}` : ""}`);
  await logger.drain();
  if (push.pushed) redirectBridge("synced", formData);
  if (push.reason === "unchanged") redirectBridge("sync_unchanged", formData);
  if (push.reason === "no_feed") redirectBridge("no_feed", formData);
  logDebug("bridge.sync_failed", { reason: push.reason, detail: push.detail });
  redirectBridge("sync_error", formData);
}

export async function disconnectBridgeAction(formData: FormData): Promise<void> {
  const session = await requireSteamSession();
  if (!session) {
    logDebug("bridge.disconnect.session_missing");
    redirect("/auth/login");
  }

  const deployment = await getBridgeDeployment(session.steamId);
  if (!deployment) {
    redirectBridge("not_configured", formData);
  }

  const logger = createBridgeLogger(session.steamId);
  const outcome = await disconnectBridge(
    {
      sshHost: deployment.sshHost,
      sshPort: deployment.sshPort,
      sshUser: deployment.sshUser,
      sshKey: deployment.sshKey,
      remoteDir: deployment.remoteDir,
      expectedHostKeyFingerprint: deployment.hostKeyFingerprint,
    },
    { onLog: logger.onLog }
  );

  if (!outcome.ok) {
    logDebug("bridge.disconnect_failed", { code: outcome.code, detail: outcome.detail });
    logger.onLog(
      `disconnect failed (${outcome.code ?? "remote"})${outcome.detail ? `: ${outcome.detail}` : ""}`
    );
    await logger.drain();
    redirectBridge(outcome.code ?? "remote", formData);
  }

  await deleteBridgeDeployment(session.steamId);
  logDebug("bridge.disconnected");
  logger.onLog("disconnect ok: remote stack removed");
  await logger.drain();
  redirectBridge("disconnected", formData);
}