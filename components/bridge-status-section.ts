import type { BridgeStatusPopoverInfo } from "@/components/CalendarBridgeStatusPopover";
import type { BridgeFeedStats, BridgeHealth } from "@/lib/calendar-bridge";
import type { BridgeStatus } from "@/lib/bridge-store";

function formatPushTime(ms: number): string {
  return `${new Date(ms).toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

export function buildBridgeStatusSection({
  bridge,
  bridgeHealth,
  bridgeFeedStats,
  t,
}: {
  bridge?: BridgeStatus;
  bridgeHealth: BridgeHealth;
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