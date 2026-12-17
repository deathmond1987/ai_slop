import { BridgeDeployForm } from "@/components/BridgeDeployForm";
import { BridgeDeployDraftCleanup } from "@/components/BridgeDeployDraftCleanup";
import { borderedButtonClass } from "@/components/ui-classes";
import { CalendarSubscriptionModalTrigger } from "@/components/CalendarSubscriptionModalTrigger";
import { BridgeActionsForms } from "@/components/BridgeActionsForms";
import { FeedCreateActions, SubscriptionLinks } from "@/components/SubscriptionLinks";
import { buildBridgeStatusSection } from "@/components/bridge-status-section";
import { getAppVersion } from "@/lib/app-version";
import { getBridgeEvents, type BridgeEvent, type BridgeStatus } from "@/lib/bridge-store";
import { checkBridgeHealth, fetchBridgeFeedStats } from "@/lib/calendar-bridge";
import { webcalFeedUrl } from "@/lib/calendar-feed-link";
import { calendarSideQueryValue, type CalendarSide } from "@/lib/display-mode";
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
  "build",
  "source_missing",
  "up",
  "health",
  "remote",
  "deploy_in_progress",
]);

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
  side,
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
  side: CalendarSide;
  feedStatus?: string;
  bridge?: BridgeStatus;
  bridgeFlash?: string;
  openGoogle?: boolean;
}) {
  const t = await getT(steamId);
  const [bridgeEvents, bridgeHealthInfo, bridgeFeedStats] = await Promise.all([
    bridgeFlash ? getBridgeEvents(steamId, 25) : Promise.resolve(undefined),
    checkBridgeHealth(bridge?.configured ? bridge.bridgeUrl : undefined, proxyUrl),
    fetchBridgeFeedStats(steamId),
  ]);
  const bridgeHealth = bridgeHealthInfo.health;
  const bridgeVersion = bridgeHealthInfo.version;
  const borderedLink = borderedButtonClass;
  const stackedButton = `${borderedLink} flex w-full items-center justify-center`;
  const sideQuery = calendarSideQueryValue(side);
  const calendarBackPath = `/calendar?month=${encodeURIComponent(monthValue)}&view=${encodeURIComponent(view)}&side=${encodeURIComponent(sideQuery)}`;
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
  const bridgeNotices = (
    <>
      {bridgeFlashBox}
      {bridgeLogBox}
    </>
  );
  const popoverBridgeNotices = bridgeNoticesInPopover ? bridgeNotices : null;
  const modalBridgeNotices = bridgeNoticesInPopover ? null : bridgeNotices;
  const {
    status: bridgeButtonStatus,
    statusTitle: bridgeButtonStatusTitle,
    statusInfo: bridgeStatusInfo,
  } = buildBridgeStatusSection({
    bridge,
    bridgeHealth,
    bridgeVersion,
    appVersion: getAppVersion(),
    bridgeFeedStats,
    t,
  });
  const bridgeActionsNode = bridge?.configured ? (
    <BridgeActionsForms t={t} monthValue={monthValue} view={view} side={sideQuery} />
  ) : null;
  const bridgeSection = bridge?.configured ? null : (
    <BridgeDeployForm
      monthValue={monthValue}
      view={view}
      side={sideQuery}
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
        localBuild: t("calendar.bridge.deploy.localBuild"),
        localBuildHelp: t("calendar.bridge.deploy.localBuildHelp"),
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
      <SubscriptionLinks
        t={t}
        stackedButton={stackedButton}
        googleUrl={googleUrl}
        showGoogleHelp={showGoogleHelp}
        webcalUrl={webcalUrl}
        subscriptionOpenPath={subscriptionOpenPath}
        monthValue={monthValue}
        view={view}
        side={sideQuery}
      />
    </>
  ) : (
    <>
      {feedFlash}
      {modalBridgeNotices}
      {bridgeSection}
      <p className="text-xs opacity-70">{t("calendar.feed.noToken")}</p>
      <FeedCreateActions
        t={t}
        stackedButton={stackedButton}
        monthValue={monthValue}
        view={view}
        side={sideQuery}
      />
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