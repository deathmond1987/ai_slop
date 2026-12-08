import "server-only";
import { createHash } from "node:crypto";
import { getCalendarFeedToken, getSteamSessionData } from "./auth-store";
import { getBridgeDeployment, updateBridgePushState } from "./bridge-store";
import { logDebug, sanitizeDebugError } from "./debug";
import { buildIcsCalendar } from "./ical";
import { collectUpcoming } from "./upcoming";
import type { IdentifiedSession } from "./types";

const INGEST_TIMEOUT_MS = 30_000;
const HEALTH_TIMEOUT_MS = 2_500;
const HEALTH_CACHE_TTL_MS = 30_000;

export type BridgeHealth = "online" | "offline" | "unknown";

const healthCache = new Map<string, { at: number; health: BridgeHealth }>();

export async function checkBridgeHealth(bridgeUrl: string | undefined): Promise<BridgeHealth> {
  if (!bridgeUrl) return "unknown";
  const cached = healthCache.get(bridgeUrl);
  if (cached && Date.now() - cached.at < HEALTH_CACHE_TTL_MS) return cached.health;

  let health: BridgeHealth = "offline";
  try {
    const response = await fetch(`${bridgeUrl.replace(/\/+$/, "")}/healthz`, {
      signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
      cache: "no-store",
    });
    health = response.ok ? "online" : "offline";
  } catch {
    health = "offline";
  }
  healthCache.set(bridgeUrl, { at: Date.now(), health });
  return health;
}

export type BridgePushReason =
  | "not_configured"
  | "no_feed"
  | "no_session"
  | "unchanged"
  | "error";

export interface BridgePushResult {
  pushed: boolean;
  reason?: BridgePushReason;
  detail?: string;
}

function sessionFromProfile(data: {
  steamId: string;
  displayName?: string;
  avatar?: string;
  apiKey?: string;
  rawgApiKey?: string;
}): IdentifiedSession {
  return {
    steamId: data.steamId,
    displayName: data.displayName,
    avatar: data.avatar,
    apiKey: data.apiKey,
    rawgApiKey: data.rawgApiKey,
  };
}

export async function pushCalendarSnapshot(
  steamId: string,
  options: { force?: boolean; now?: () => number } = {}
): Promise<BridgePushResult> {
  const deployment = await getBridgeDeployment(steamId);
  if (!deployment) return { pushed: false, reason: "not_configured" };

  const feedToken = await getCalendarFeedToken(steamId);
  if (!feedToken) return { pushed: false, reason: "no_feed" };

  const profile = await getSteamSessionData(steamId);
  if (!profile?.steamId) return { pushed: false, reason: "no_session" };

  const session = sessionFromProfile(profile);

  let ics: string;
  try {
    const result = await collectUpcoming(
      session,
      session.rawgApiKey ?? process.env.RAWG_API_KEY
    );
    ics = buildIcsCalendar(result.games);
  } catch (error) {
    logDebug("bridge.ics_build_failed", { error: sanitizeDebugError(error) });
    await updateBridgePushState(steamId, { lastError: "ics_build_failed" });
    return { pushed: false, reason: "error", detail: "ics_build_failed" };
  }

  const hash = createHash("sha256").update(ics).digest("hex");
  const force = options.force ?? false;
  if (!force && deployment.lastHash === hash) {
    return { pushed: false, reason: "unchanged" };
  }

  try {
    const response = await fetch(`${deployment.bridgeUrl}/ingest`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${deployment.ingestKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        token: feedToken,
        ics,
        generatedAt: new Date().toISOString(),
      }),
      signal: AbortSignal.timeout(INGEST_TIMEOUT_MS),
    });

    if (!response.ok) {
      const detail = `ingest_http_${response.status}`;
      await updateBridgePushState(steamId, { lastError: detail });
      logDebug("bridge.push_failed", { status: response.status });
      return { pushed: false, reason: "error", detail };
    }

    await updateBridgePushState(steamId, {
      lastHash: hash,
      lastPushAt: (options.now ?? (() => Date.now()))(),
      lastError: undefined,
    });
    logDebug("bridge.pushed", { bytes: ics.length });
    return { pushed: true };
  } catch (error) {
    const detail = sanitizeDebugError(error);
    await updateBridgePushState(steamId, { lastError: detail.slice(0, 200) });
    logDebug("bridge.push_failed", { error: detail });
    return { pushed: false, reason: "error", detail };
  }
}

export async function notifyBridgeRevocation(
  steamId: string,
  feedToken: string
): Promise<boolean> {
  const deployment = await getBridgeDeployment(steamId);
  if (!deployment) return false;

  try {
    const response = await fetch(`${deployment.bridgeUrl}/ingest`, {
      method: "DELETE",
      headers: {
        authorization: `Bearer ${deployment.ingestKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ token: feedToken }),
      signal: AbortSignal.timeout(INGEST_TIMEOUT_MS),
    });
    if (!response.ok) {
      logDebug("bridge.revocation_unhealthy", { status: response.status });
      return false;
    }
    logDebug("bridge.revoked");
    return true;
  } catch (error) {
    logDebug("bridge.revocation_failed", { error: sanitizeDebugError(error) });
    return false;
  }
}