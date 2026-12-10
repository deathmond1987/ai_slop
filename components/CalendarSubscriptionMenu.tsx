import {
  disconnectBridgeAction,
  redeployBridgeAction,
  syncBridgeNowAction,
} from "@/app/actions/bridge";
import {
  createCalendarFeedLink,
  revokeCalendarFeedLink,
} from "@/app/actions/calendar-feed";
import { BridgeDeployForm } from "@/components/BridgeDeployForm";
import { BridgeDeployDraftCleanup } from "@/components/BridgeDeployDraftCleanup";
import { PendingSubmitButton } from "@/components/PendingSubmitButton";
import { CalendarExportButton } from "@/components/CalendarExportButton";
import { CalendarSubscriptionModalTrigger } from "@/components/CalendarSubscriptionModalTrigger";
import { getBridgeEvents, type BridgeEvent, type BridgeStatus } from "@/lib/bridge-store";
import { checkBridgeHealth, fetchBridgeFeedStats } from "@/lib/calendar-bridge";
import { webcalFeedUrl } from "@/lib/calendar-feed-link";
import { getT } from "@/lib/i18n";

const BRIDGE_ERROR_STATUSES = new Set([
  "invalid_input",
  "save_failed",
  "no_feed",
  "sync_error",
  "connect",
  "auth",
  "host_key",
  "compose_missing",
  "pull",
  "up",
  "health",
  "remote",
  "deploy_in_progress",
]);

function formatPushTime(ms: number): string {
  return `${new Date(ms).toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

function BridgeLogBox({ events, title }: { events: BridgeEvent[]; title: string }) {
  if (!events.length) return null;
  return (
    <div className="rounded border border-zinc-200 dark:border-zinc-800 px-2 py-1 flex flex-col gap-1">
      <span className="text-xs font-medium">{title}</span>
      <div className="max-h-36 overflow-y-auto font-mono text-[11px] leading-4 opacity-80 whitespace-pre-wrap break-all">
        {events.map((event) => (
          <div key={event.id}>
            {`${new Date(event.createdAt).toISOString().slice(11, 19)} ${event.message}`}
          </div>
        ))}
      </div>
    </div>
  );
}

export async function CalendarSubscriptionMenu({
  steamId,
  proxyUrl,
  feedPath,
  feedUrl,
  googleUrl,
  monthValue,
  view,
  feedStatus,
  bridge,
  bridgeFlash,
  openGoogle = false,
}: {
  steamId: string;
  proxyUrl?: string;
  feedPath?: string;
  feedUrl?: string;
  googleUrl?: string;
  monthValue: string;
  view: string;
  feedStatus?: string;
  bridge?: BridgeStatus;
  bridgeFlash?: string;
  openGoogle?: boolean;
}) {
  const t = await getT(steamId);
  const [bridgeEvents, bridgeHealth, bridgeFeedStats] = await Promise.all([
    bridgeFlash ? getBridgeEvents(steamId, 25) : Promise.resolve(undefined),
    checkBridgeHealth(bridge?.configured ? bridge.bridgeUrl : undefined, proxyUrl),
    fetchBridgeFeedStats(steamId),
  ]);
  const borderedLink =
    "rounded border border-[var(--surface-border)] bg-[var(--surface)] px-2 py-1 text-xs text-[var(--foreground)] hover:bg-[var(--surface-muted)]";
  const stackedButton = `${borderedLink} flex w-full items-center justify-center`;
  const smallFormButton = borderedLink;
  const calendarBackPath = `/calendar?month=${encodeURIComponent(monthValue)}&view=${encodeURIComponent(view)}`;
  const subscriptionOpenPath = feedPath ? `${feedPath}&open=1` : undefined;
  const feedFlash =
    feedStatus === "created" ? (
      <div className="text-xs rounded border border-green-300 dark:border-green-700 bg-green-100 dark:bg-green-900/30 px-3 py-2">
        {t("calendar.feed.flash.created")}
      </div>
    ) : feedStatus === "create_failed" ? (
      <div className="text-xs rounded border border-red-300 dark:border-red-700 bg-red-100 dark:bg-red-900/30 px-3 py-2">
        {t("calendar.feed.flash.create_failed")}
      </div>
    ) : feedStatus === "revoked" ? (
      <div className="text-xs rounded border border-yellow-300 dark:border-yellow-700 bg-yellow-100 dark:bg-yellow-900/30 px-3 py-2">
        {t("calendar.feed.flash.revoked")}
      </div>
    ) : null;
  const bridgeFlashBox = bridgeFlash ? (
    <div
      className={
        BRIDGE_ERROR_STATUSES.has(bridgeFlash)
          ? "text-xs rounded border border-red-300 dark:border-red-700 bg-red-100 dark:bg-red-900/30 px-3 py-2"
          : "text-xs rounded border border-green-300 dark:border-green-700 bg-green-100 dark:bg-green-900/30 px-3 py-2"
      }
    >
      {t(`calendar.bridge.flash.${bridgeFlash}`)}
    </div>
  ) : null;
  const bridgeLogBox = bridgeFlash ? (
    <BridgeLogBox events={bridgeEvents ?? []} title={t("calendar.bridge.logs.title")} />
  ) : null;
  const bridgeNoticesInPopover = Boolean(bridgeFlash && bridge?.configured);
  const popoverBridgeNotices = bridgeNoticesInPopover ? (
    <>
      {bridgeFlashBox}
      {bridgeLogBox}
    </>
  ) : null;
  const modalBridgeNotices = bridgeNoticesInPopover ? null : (
    <>
      {bridgeFlashBox}
      {bridgeLogBox}
    </>
  );
  const bridgeButtonStatus =
    bridge?.configured && (bridgeHealth === "online" || bridgeHealth === "offline")
      ? bridgeHealth
      : undefined;
  const bridgeButtonStatusTitle = bridgeButtonStatus
    ? `${t("calendar.bridge.status.connection")}: ${
        bridgeButtonStatus === "online"
          ? t("calendar.bridge.status.online")
          : t("calendar.bridge.status.offline")
      }`
    : undefined;
  const bridgeStatusInfo =
    bridge?.configured && bridgeButtonStatus
      ? {
          domain: bridge.domain ?? bridge.bridgeUrl,
          domainLabel: t("calendar.bridge.deploy.domain"),
          connectionLabel: t("calendar.bridge.status.connection"),
          statusLabel:
            bridgeButtonStatus === "online"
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
  const bridgeActionsNode = bridge?.configured ? (
    <div className="flex flex-col gap-1.5">
      <form action={syncBridgeNowAction} className="w-full">
        <input type="hidden" name="month" value={monthValue} />
        <input type="hidden" name="view" value={view} />
        <PendingSubmitButton
          label={t("calendar.bridge.status.syncNow")}
          className={`${smallFormButton} w-full inline-flex items-center justify-center gap-1 disabled:opacity-60`}
        />
      </form>
      <form action={redeployBridgeAction} className="w-full">
        <input type="hidden" name="month" value={monthValue} />
        <input type="hidden" name="view" value={view} />
        <PendingSubmitButton
          label={t("calendar.bridge.status.redeploy")}
          className={`${smallFormButton} w-full inline-flex items-center justify-center gap-1 disabled:opacity-60`}
        />
      </form>
      <form action={disconnectBridgeAction} className="w-full">
        <input type="hidden" name="month" value={monthValue} />
        <input type="hidden" name="view" value={view} />
        <button
          type="submit"
          className={`${smallFormButton} w-full inline-flex items-center justify-center text-red-600`}
        >
          {t("calendar.bridge.status.disconnect")}
        </button>
      </form>
    </div>
  ) : null;
  const bridgeSection = bridge?.configured ? null : (
    <BridgeDeployForm
      monthValue={monthValue}
      view={view}
      defaultOpen={Boolean(bridgeFlash && BRIDGE_ERROR_STATUSES.has(bridgeFlash))}
      labels={{
        title: t("calendar.bridge.deploy.title"),
        help: t("calendar.bridge.deploy.help"),
        domain: t("calendar.bridge.deploy.domain"),
        domainPlaceholder: t("calendar.bridge.deploy.domainPlaceholder"),
        sshHost: t("calendar.bridge.deploy.sshHost"),
        sshUser: t("calendar.bridge.deploy.sshUser"),
        sshPort: t("calendar.bridge.deploy.sshPort"),
        sshKey: t("calendar.bridge.deploy.sshKey"),
        sshKeyPlaceholder: t("calendar.bridge.deploy.sshKeyPlaceholder"),
        remoteDir: t("calendar.bridge.deploy.remoteDir"),
        submit: t("calendar.bridge.deploy.submit"),
        pending: t("calendar.bridge.deploy.pending"),
      }}
    />
  );
  const showGoogleHelp = Boolean(openGoogle && feedUrl && googleUrl);
  const googleHelp =
    showGoogleHelp && googleUrl ? (
      <div className="text-xs rounded border border-sky-300 dark:border-sky-700 bg-sky-100 dark:bg-sky-900/30 px-3 py-2">
        <p className="mb-2">{t("calendar.google.help")}</p>
        <div className="flex flex-col gap-1.5">
          <a
            href={googleUrl}
            target="_blank"
            rel="noreferrer"
            data-external="true"
            className={stackedButton}
          >
            {t("calendar.google.open")}
          </a>
          <a href={calendarBackPath} className={stackedButton}>
            {t("calendar.google.back")}
          </a>
        </div>
      </div>
    ) : null;
  const webcalUrl = feedUrl ? webcalFeedUrl(feedUrl) : undefined;
  const subscriptionContent = feedPath ? (
    <>
      {feedFlash}
      {modalBridgeNotices}
      {bridgeSection}
      {googleHelp}
      <div className="flex flex-col gap-1.5">
        {googleUrl && !showGoogleHelp ? (
          <a
            href={googleUrl}
            target="_blank"
            rel="noreferrer"
            data-external="true"
            className={stackedButton}
          >
            {t("calendar.subscribe.google")}
          </a>
        ) : null}
        {webcalUrl ? (
          <a
            href={webcalUrl}
            data-external="true"
            className={stackedButton}
          >
            {t("calendar.subscribe.webcal")}
          </a>
        ) : null}
        <a
          href={subscriptionOpenPath}
          target="_blank"
          rel="noreferrer"
          data-external="true"
          className={stackedButton}
        >
          {t("calendar.subscribe.ics")}
        </a>
        <CalendarExportButton
          label={t("calendar.export.ics")}
          className={stackedButton}
        />
        <form action={revokeCalendarFeedLink} className="w-full">
          <input type="hidden" name="month" value={monthValue} />
          <input type="hidden" name="view" value={view} />
          <button type="submit" className={`${stackedButton} text-red-600`}>
            {t("calendar.feed.revoke")}
          </button>
        </form>
      </div>
    </>
  ) : (
    <>
      {feedFlash}
      {modalBridgeNotices}
      {bridgeSection}
      <p className="text-xs opacity-70">{t("calendar.feed.noToken")}</p>
      <div className="flex flex-col gap-1.5">
        <form action={createCalendarFeedLink} className="w-full">
          <input type="hidden" name="month" value={monthValue} />
          <input type="hidden" name="view" value={view} />
          <button type="submit" className={stackedButton}>
            {t("calendar.subscribe.create")}
          </button>
        </form>
        <CalendarExportButton
          label={t("calendar.export.ics")}
          className={stackedButton}
        />
      </div>
    </>
  );

  const hasFlash = Boolean(feedStatus || bridgeFlash);

  return (
    <CalendarSubscriptionModalTrigger
      key={`${feedStatus ?? "subscription"}-${bridgeFlash ?? ""}`}
      label={t("calendar.subscribe.menu")}
      initialOpen={hasFlash && !bridgeNoticesInPopover}
      clearHref={hasFlash ? calendarBackPath : undefined}
      status={bridgeButtonStatus}
      statusTitle={bridgeButtonStatusTitle}
      statusInfo={bridgeStatusInfo}
      statusActions={bridgeActionsNode}
      statusNotices={popoverBridgeNotices}
      statusInitialOpen={bridgeNoticesInPopover}
    >
      <BridgeDeployDraftCleanup />
      {subscriptionContent}
    </CalendarSubscriptionModalTrigger>
  );
}