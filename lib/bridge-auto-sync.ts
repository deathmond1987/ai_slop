import "server-only";
import { appendBridgeEvents, listBridgeDeploymentSteamIds } from "./bridge-store";
import { pushCalendarSnapshot, type BridgePushResult } from "./calendar-bridge";
import { logDebug, sanitizeDebugError } from "./debug";
import { processSingleton } from "./process-singleton";

export const BRIDGE_AUTO_SYNC_DEFAULT_INTERVAL_HOURS = 6;
const BRIDGE_AUTO_SYNC_MAX_INTERVAL_HOURS = 168;
const BRIDGE_AUTO_SYNC_BOOT_DELAY_MS = 120_000;
const HOUR_MS = 3_600_000;

type BridgePushFn = (steamId: string) => Promise<BridgePushResult>;

interface BridgeAutoSyncState {
  running: boolean;
  stop?: () => void;
}

const autoSyncState = processSingleton<BridgeAutoSyncState>("bridge.autoSync", () => ({
  running: false,
}));

/**
 * Parses BRIDGE_AUTO_SYNC_INTERVAL_HOURS: unset/empty or invalid values fall
 * back to the default, `0` (and any negative number) disables auto-sync,
 * values above the cap (one week) are treated as invalid.
 */
export function parseBridgeAutoSyncIntervalHours(raw?: string): number {
  if (raw === undefined || raw.trim() === "") return BRIDGE_AUTO_SYNC_DEFAULT_INTERVAL_HOURS;
  const value = Number(raw);
  if (!Number.isFinite(value) || value > BRIDGE_AUTO_SYNC_MAX_INTERVAL_HOURS) {
    logDebug("bridge.auto_sync.invalid_interval", {
      raw,
      fallbackHours: BRIDGE_AUTO_SYNC_DEFAULT_INTERVAL_HOURS,
    });
    return BRIDGE_AUTO_SYNC_DEFAULT_INTERVAL_HOURS;
  }
  return Math.max(0, value);
}

/**
 * One auto-sync sweep: pushes a snapshot for every configured bridge
 * deployment without `force` (unchanged calendars are deduped by hash and
 * skip the ingest POST). Bridge events are written only when a snapshot was
 * actually pushed or the push failed; a throwing push never aborts the sweep.
 */
export async function runBridgeAutoSyncPass(push: BridgePushFn = pushCalendarSnapshot): Promise<void> {
  if (autoSyncState.running) {
    logDebug("bridge.auto_sync.pass_skipped");
    return;
  }
  autoSyncState.running = true;
  try {
    const steamIds = await listBridgeDeploymentSteamIds();
    for (const steamId of steamIds) {
      try {
        const result = await push(steamId);
        if (result.pushed) {
          await appendBridgeEvents(steamId, [{ createdAt: Date.now(), message: "auto-sync: ok" }]);
        } else if (result.reason === "error") {
          const detail = result.detail ?? "unknown";
          await appendBridgeEvents(steamId, [
            { createdAt: Date.now(), message: `auto-sync: error: ${detail}` },
          ]);
        }
      } catch (error) {
        logDebug("bridge.auto_sync.user_failed", { steamId, error: sanitizeDebugError(error) });
      }
    }
  } finally {
    autoSyncState.running = false;
  }
}

/**
 * Starts the background auto-sync timer (called once from instrumentation).
 * The first sweep runs ~2 minutes after boot so a restart catches the bridge
 * up quickly; later sweeps follow the configured interval. Returns a stop
 * handle, or `null` when auto-sync is disabled or already running.
 */
export function startBridgeAutoSync(): (() => void) | null {
  const hours = parseBridgeAutoSyncIntervalHours(process.env.BRIDGE_AUTO_SYNC_INTERVAL_HOURS);
  if (hours <= 0) {
    logDebug("bridge.auto_sync.disabled");
    return null;
  }
  if (autoSyncState.stop) {
    logDebug("bridge.auto_sync.already_started");
    return null;
  }

  const bootTimer: ReturnType<typeof setTimeout> = setTimeout(() => {
    void runBridgeAutoSyncPass();
  }, BRIDGE_AUTO_SYNC_BOOT_DELAY_MS);
  const intervalTimer: ReturnType<typeof setInterval> = setInterval(() => {
    void runBridgeAutoSyncPass();
  }, hours * HOUR_MS);
  bootTimer.unref?.();
  intervalTimer.unref?.();

  const stop = () => {
    clearTimeout(bootTimer);
    clearInterval(intervalTimer);
    autoSyncState.stop = undefined;
    logDebug("bridge.auto_sync.stopped");
  };
  autoSyncState.stop = stop;
  logDebug("bridge.auto_sync.started", { intervalHours: hours });
  return stop;
}