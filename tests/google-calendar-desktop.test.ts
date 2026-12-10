import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const actionSource = readFileSync(
  new URL("../app/actions/calendar-feed.ts", import.meta.url),
  "utf8",
);
const pageSource = readFileSync(
  new URL("../app/calendar/page.tsx", import.meta.url),
  "utf8",
);
const subscriptionMenuSource = readFileSync(
  new URL("../components/CalendarSubscriptionMenu.tsx", import.meta.url),
  "utf8",
);
const subscriptionLinksSource = readFileSync(
  new URL("../components/SubscriptionLinks.tsx", import.meta.url),
  "utf8",
);
const bridgeStatusSectionSource = readFileSync(
  new URL("../components/bridge-status-section.ts", import.meta.url),
  "utf8",
);
const subscriptionTriggerSource = readFileSync(
  new URL("../components/CalendarSubscriptionModalTrigger.tsx", import.meta.url),
  "utf8",
);
const statusPopoverSource = readFileSync(
  new URL("../components/CalendarBridgeStatusPopover.tsx", import.meta.url),
  "utf8",
);
const subscriptionPopoverSource = readFileSync(
  new URL("../components/CalendarSubscriptionPopover.tsx", import.meta.url),
  "utf8",
);
const globalsCssSource = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
const modalShellSource = readFileSync(
  new URL("../components/ModalShell.tsx", import.meta.url),
  "utf8",
);
const modalOverlaySource = readFileSync(
  new URL("../components/ModalOverlay.tsx", import.meta.url),
  "utf8",
);
const wishlistModalSource = readFileSync(
  new URL("../components/WishlistDiscountsModal.tsx", import.meta.url),
  "utf8",
);
const layoutSource = readFileSync(
  new URL("../app/layout.tsx", import.meta.url),
  "utf8",
);
const desktopLinksSource = readFileSync(
  new URL("../components/DesktopExternalLinks.tsx", import.meta.url),
  "utf8",
);
const capabilities = JSON.parse(
  readFileSync(
    new URL("../desktop/src-tauri/capabilities/default.json", import.meta.url),
    "utf8",
  ),
);
const sidecarCapabilities = JSON.parse(
  readFileSync(
    new URL("../desktop/src-tauri/capabilities/sidecar.json", import.meta.url),
    "utf8",
  ),
);
const en = JSON.parse(readFileSync(new URL("../i18n/en.json", import.meta.url), "utf8"));
const ru = JSON.parse(readFileSync(new URL("../i18n/ru.json", import.meta.url), "utf8"));

test("calendar feed creation redirects to a local calendar page instead of Google", () => {
  assert.ok(!actionSource.includes("redirect(googleCalendarImportUrl"));
  assert.ok(actionSource.includes('params.set("openGoogle", "1")'));
  assert.ok(actionSource.includes('redirectFeedLink("created", formData, true)'));
});

test("subscription feedback renders inside the subscription modal, not on the calendar page", () => {
  assert.ok(pageSource.includes('const openGoogle = openGoogleParam === "1"'));
  assert.ok(pageSource.includes("feedStatus={feedStatus}"));
  assert.ok(pageSource.includes("openGoogle={openGoogle}"));
  assert.ok(!pageSource.includes('t("calendar.feed.flash.created")'));
  assert.ok(!pageSource.includes('t("calendar.feed.flash.revoked")'));
  assert.ok(!pageSource.includes('t("calendar.google.open")'));
  assert.ok(!pageSource.includes('t("calendar.google.back")'));
  assert.ok(subscriptionMenuSource.includes('t("calendar.feed.flash.created")'));
  assert.ok(subscriptionMenuSource.includes('t("calendar.feed.flash.revoked")'));
  assert.ok(subscriptionMenuSource.includes('t("calendar.google.help")'));
  assert.ok(subscriptionMenuSource.includes('t("calendar.google.open")'));
  assert.ok(subscriptionMenuSource.includes('t("calendar.google.back")'));
  assert.ok(subscriptionMenuSource.includes("href={calendarBackPath}"));
  assert.ok(subscriptionMenuSource.includes('data-external="true"'));
  assert.ok(
    subscriptionMenuSource.includes("const hasFlash = Boolean(feedStatus || bridgeFlash)"),
  );
  assert.ok(
    subscriptionMenuSource.includes("initialOpen={hasFlash && !bridgeNoticesInPopover}"),
  );
});

test("subscription modal stays open after create and revoke submit", () => {
  assert.ok(subscriptionTriggerSource.includes("useState(initialOpen)"));
  assert.ok(
    subscriptionMenuSource.includes('key={`${feedStatus ?? "subscription"}-${bridgeFlash ?? ""}`}'),
  );
  assert.ok(!subscriptionTriggerSource.includes("useEffect"));
  assert.ok(subscriptionTriggerSource.includes("router.replace(clearHref"));
});

test("layout mounts desktop external link interceptor", () => {
  assert.ok(layoutSource.includes('import { DesktopExternalLinks } from "@/components/DesktopExternalLinks"'));
  assert.ok(layoutSource.includes("<DesktopExternalLinks />"));
});

test("desktop interceptor opens only marked external links through Tauri shell", () => {
  assert.ok(desktopLinksSource.includes('window.__TAURI__?.shell?.open'));
  assert.ok(desktopLinksSource.includes('a[data-external="true"]'));
  assert.ok(desktopLinksSource.includes('document.addEventListener("click", onClick, true)'));
  assert.ok(desktopLinksSource.includes("openExternal(url.toString())"));
  assert.ok(desktopLinksSource.includes("event.preventDefault()"));
});

test("desktop Tauri capabilities allow shell open for http links", () => {
  assert.ok(capabilities.permissions.includes("shell:default"));
});

test("sidecar remote Tauri capability allows local WebView external links", () => {
  assert.ok(sidecarCapabilities.windows.includes("main"));
  assert.ok(sidecarCapabilities.remote.urls.includes("http://127.0.0.1:*"));
  assert.ok(sidecarCapabilities.remote.urls.includes("http://localhost:*"));
  assert.ok(sidecarCapabilities.permissions.includes("shell:allow-open"));
});

test("calendar page uses a unified subscription menu", () => {
  assert.ok(pageSource.includes("<CalendarSubscriptionMenu"));
  assert.ok(subscriptionMenuSource.includes('t("calendar.subscribe.menu")'));
  assert.ok(subscriptionLinksSource.includes('t("calendar.subscribe.google")'));
  assert.ok(subscriptionLinksSource.includes('t("calendar.subscribe.webcal")'));
  assert.ok(subscriptionLinksSource.includes('t("calendar.subscribe.ics")'));
  assert.ok(subscriptionLinksSource.includes('t("calendar.export.ics")'));
  assert.ok(subscriptionLinksSource.includes('t("calendar.subscribe.create")'));
  assert.ok(subscriptionMenuSource.includes('t("calendar.feed.noToken")'));
  assert.ok(subscriptionLinksSource.includes('action={createCalendarFeedLink}'));
  assert.ok(subscriptionLinksSource.includes('action={revokeCalendarFeedLink}'));
  assert.ok(subscriptionMenuSource.includes('data-external="true"'));
});

test("calendar subscription button opens anchored popovers instead of a modal shell", () => {
  assert.ok(subscriptionMenuSource.includes("<CalendarSubscriptionModalTrigger"));
  assert.ok(!subscriptionMenuSource.includes("<details"));
  assert.ok(subscriptionTriggerSource.includes("<CalendarSubscriptionPopover"));
  assert.ok(!subscriptionTriggerSource.includes("<ModalShell"));
  assert.ok(subscriptionTriggerSource.includes('aria-haspopup="dialog"'));
  assert.ok(subscriptionPopoverSource.includes('role="dialog"'));
  assert.ok(subscriptionPopoverSource.includes("[data-subscription-trigger-group]"));
  assert.ok(statusPopoverSource.includes('role="dialog"'));
  assert.ok(wishlistModalSource.includes("<ModalShell"));
  assert.ok(modalShellSource.includes("wishlist-modal-panel fixed left-1/2 top-1/2"));
  assert.ok(modalShellSource.includes('from "./ModalOverlay"'));
  assert.ok(modalOverlaySource.includes('aria-modal="true"'));
});

test("subscription popover stacks buttons in a column and widens for logs", () => {
  assert.ok(!subscriptionMenuSource.includes("flex items-center gap-2 flex-wrap"));
  assert.ok(subscriptionMenuSource.includes("const stackedButton ="));
  assert.ok(subscriptionMenuSource.includes("flex flex-col gap-1.5"));
  assert.ok(globalsCssSource.includes(".calendar-subscription-popover"));
  assert.ok(globalsCssSource.includes("width: max-content"));
  assert.ok(
    globalsCssSource.includes("max-width: min(32rem, calc(100vw - 1.5rem))"),
  );
});

test("calendar subscription menu shows the bridge deploy log", () => {
  assert.ok(!pageSource.includes("getBridgeEvents"));
  assert.ok(subscriptionMenuSource.includes("bridgeFlash ? getBridgeEvents(steamId, 25)"));
  assert.ok(subscriptionMenuSource.includes("<BridgeLogBox"));
  assert.ok(subscriptionMenuSource.includes('t("calendar.bridge.logs.title")'));
  assert.ok(subscriptionMenuSource.includes("max-h-36 overflow-y-auto font-mono"));
});

test("bridge deploy log only renders right after a bridge action flash", () => {
  assert.ok(
    subscriptionMenuSource.includes(
      "const bridgeLogBox = bridgeFlash ? ("
    )
  );
});

test("configured-bridge action logs render inside the server menu popover", () => {
  assert.ok(
    subscriptionMenuSource.includes(
      "const bridgeNoticesInPopover = Boolean(bridgeFlash && bridge?.configured)",
    ),
  );
  assert.ok(subscriptionMenuSource.includes("statusNotices={popoverBridgeNotices}"));
  assert.ok(subscriptionMenuSource.includes("statusInitialOpen={bridgeNoticesInPopover}"));
  assert.ok(subscriptionTriggerSource.includes("notices={statusNotices}"));
  assert.ok(subscriptionTriggerSource.includes("useState(Boolean(statusInitialOpen))"));
  assert.ok(statusPopoverSource.includes("notices"));
  assert.ok(
    subscriptionMenuSource.includes(
      "const popoverBridgeNotices = bridgeNoticesInPopover ? bridgeNotices : null",
    ),
  );
  assert.ok(
    subscriptionMenuSource.includes(
      "const modalBridgeNotices = bridgeNoticesInPopover ? null : bridgeNotices",
    ),
  );
});

test("bridge connection health streams inside the subscription menu", () => {
  assert.ok(!pageSource.includes("checkBridgeHealth"));
  assert.ok(pageSource.includes("proxyUrl={session.proxyUrl}"));
  assert.ok(
    subscriptionMenuSource.includes(
      "checkBridgeHealth(bridge?.configured ? bridge.bridgeUrl : undefined, proxyUrl)"
    )
  );
  assert.ok(bridgeStatusSectionSource.includes('t("calendar.bridge.status.connection")'));
  assert.ok(bridgeStatusSectionSource.includes('t("calendar.bridge.status.online")'));
  assert.ok(bridgeStatusSectionSource.includes('t("calendar.bridge.status.offline")'));
  for (const dict of [en, ru]) {
    assert.ok(dict["calendar.bridge.status.connection"]);
    assert.ok(dict["calendar.bridge.status.online"]);
    assert.ok(dict["calendar.bridge.status.offline"]);
    assert.ok(dict["calendar.bridge.status.unknown"]);
  }
});

test("google calendar button uses a webcal cid deep link from the verified bridge", () => {
  assert.ok(pageSource.includes("googleCalendarImportUrl(bridgeFeedUrl)"));
  assert.ok(!pageSource.includes("googleCalendarImportUrl(publicFeedUrl)"));
  assert.ok(pageSource.includes("bridgeStatus.lastPushAt"));
  assert.ok(subscriptionLinksSource.includes('t("calendar.subscribe.google")'));
  assert.ok(subscriptionMenuSource.includes("webcalFeedUrl"));
});

test("google calendar desktop translation keys exist in both dictionaries", () => {
  for (const dict of [en, ru]) {
    assert.ok(dict["calendar.google.help"]);
    assert.ok(dict["calendar.google.open"]);
    assert.ok(dict["calendar.google.back"]);
    assert.ok(dict["calendar.subscribe.google"]);
    assert.ok(dict["calendar.subscribe.webcal"]);
    assert.ok(dict["calendar.subscribe.menu"]);
    assert.ok(dict["calendar.subscribe.create"]);
    assert.ok(dict["calendar.feed.noToken"]);
  }
});
