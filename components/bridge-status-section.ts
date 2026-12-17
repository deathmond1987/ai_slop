import type { BridgeStatusPopoverInfo } from "@/components/CalendarBridgeStatusPopover";
import type { BridgeFeedStats, BridgeHealth } from "@/lib/calendar-bridge";
import type { BridgeStatus } from "@/lib/bridge-store";
import { isVersionOlder } from "@/lib/version-compare";

function formatPushTime(ms: number): string {
  return `${new Date(ms).toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

export function buildBridgeStatusSection({
  bridge,
  bridgeHealth,
  bridgeVersion,
  appVersion,
  bridgeFeedStats,
  t,
}: {
  bridge?: BridgeStatus;
  bridgeHealth: BridgeHealth;
  bridgeVersion?: string;
  appVersion?: string;
  bridgeFeedStats?: BridgeFeedStats;
  t: (key: string) => string;
}): {
  status?: "online" | "offline";
  statusTitle?: string;
  statusInfo?: BridgeStatusPopoverInfo;
} {
  const status =
    bridge?.configured && (bridgeHealth === "online" || bridgeHealth === "offline")
      ? bridgeHealth
      : undefined;
  const statusTitle = status
    ? `${t("calendar.bridge.status.connection")}: ${
        status === "online"
          ? t("calendar.bridge.status.online")
          : t("calendar.bridge.status.offline")
      }`
    : undefined;
  const versionStale =
    status === "online" &&
    bridgeVersion &&
    appVersion &&
    isVersionOlder(bridgeVersion, appVersion);
  const statusInfo =
    bridge?.configured && status
      ? {
          domain: bridge.domain ?? bridge.bridgeUrl,
          domainLabel: t("calendar.bridge.deploy.domain"),
          connectionLabel: t("calendar.bridge.status.connection"),
          statusLabel:
            status === "online"
              ? t("calendar.bridge.status.online")
              : t("calendar.bridge.status.offline"),
          versionLabel: t("calendar.bridge.status.version"),
          versionValue: bridgeVersion || t("calendar.bridge.status.unknown"),
          versionStaleLabel: versionStale
            ? t("calendar.bridge.status.outdated")
            : undefined,
          lastSyncLabel: t("calendar.bridge.status.lastSync"),
          lastSyncValue: bridge.lastPushAt
            ? formatPushTime(bridge.lastPushAt)
            : t("calendar.bridge.status.never"),
          googleSyncLabel: t("calendar.bridge.status.googleSync"),
          googleSyncValue: bridgeFeedStats
            ? bridgeFeedStats.lastGoogleFetchedAt
              ? formatPushTime(bridgeFeedStats.lastGoogleFetchedAt)
              : t("calendar.bridge.status.never")
            : t("calendar.bridge.status.unknown"),
        }
      : undefined;
  return { status, statusTitle, statusInfo };
}