import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

test("calendar page streams the subscription menu instead of blocking on bridge probes", () => {
  const page = read("../app/calendar/page.tsx");
  const menu = read("../components/CalendarSubscriptionMenu.tsx");

  assert.doesNotMatch(page, /checkBridgeHealth|fetchBridgeFeedStats|getBridgeEvents/);
  assert.match(page, /<Suspense\s+fallback=\{\s*<span\s+aria-hidden="true"/);
  assert.match(page, /<\/span>\s*\}\s*>\s*<CalendarSubscriptionMenu/);
  assert.match(page, /proxyUrl=\{session\.proxyUrl\}/);
  assert.doesNotMatch(page, /bridgeHealth=\{|bridgeFeedStats=\{|bridgeEvents=\{/);

  assert.match(
    menu,
    /checkBridgeHealth\(bridge\?\.configured \? bridge\.bridgeUrl : undefined, proxyUrl\)/
  );
  assert.match(menu, /fetchBridgeFeedStats\(steamId\)/);
  assert.match(
    menu,
    /bridgeFlash \? getBridgeEvents\(steamId, 25\) : Promise\.resolve\(undefined\)/
  );
  assert.doesNotMatch(menu, /bridgeHealth\?:|bridgeFeedStats\?:|bridgeEvents\?:/);
});

test("session, preferences, and bridge deployment reads dedup per request", () => {
  const authStore = read("../lib/auth-store.ts");
  const session = read("../lib/session.ts");
  const bridgeStore = read("../lib/bridge-store.ts");

  assert.match(authStore, /import \{ cache \} from "react";/);
  assert.match(authStore, /export const getUserPreferences = cache\(async \(steamId: string\)/);
  assert.match(session, /import \{ cache \} from "react";/);
  assert.match(session, /export const getSteamSession = cache\(async \(\)/);
  assert.match(bridgeStore, /import \{ cache \} from "react";/);
  assert.match(bridgeStore, /export const getBridgeDeployment = cache\(async \(steamId: string\)/);
});

test("early access badge loads while hidden and polls fast only while its tab is visible", () => {
  const panel = read("../components/CalendarSidePanel.tsx");

  assert.match(panel, /const EARLY_ACCESS_POLL_MS = 1500;/);
  assert.match(panel, /const EARLY_ACCESS_BADGE_RETRY_MS = 5000;/);
  assert.doesNotMatch(panel, /if \(!earlyAccessLoading \|\| side !== "earlyAccess"\) return;/);
  assert.match(panel, /if \(!earlyAccessLoading\) return;/);
  assert.match(
    panel,
    /side === "earlyAccess" \? EARLY_ACCESS_POLL_MS : EARLY_ACCESS_BADGE_RETRY_MS/
  );
  assert.match(panel, /\[earlyAccessLoading, side, loadEarlyAccess\]/);
});

test("history view documents its client-side fetch trade-off", () => {
  const history = read("../components/HistoryView.tsx");

  assert.match(history, /Intentionally client-fetched/);
});