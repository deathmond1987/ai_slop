import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";

register(new URL("./ts-extension-resolver.mjs", import.meta.url).href, import.meta.url);

const feedActionsSource = readFileSync(
  new URL("../app/actions/calendar-feed.ts", import.meta.url),
  "utf8"
);
const homepageTokenSource = readFileSync(
  new URL("../app/actions/homepage-token.ts", import.meta.url),
  "utf8"
);
const settingsActionsSource = readFileSync(
  new URL("../app/actions/settings.ts", import.meta.url),
  "utf8"
);
const onboardingActionsSource = readFileSync(
  new URL("../app/actions/onboarding.ts", import.meta.url),
  "utf8"
);
const bridgeActionsSource = readFileSync(
  new URL("../app/actions/bridge.ts", import.meta.url),
  "utf8"
);
const subscriptionMenuSource = readFileSync(
  new URL("../components/CalendarSubscriptionMenu.tsx", import.meta.url),
  "utf8"
);
const blacklistSource = readFileSync(
  new URL("../components/EarlyAccessBlacklistButton.tsx", import.meta.url),
  "utf8"
);
const settingsPageSource = readFileSync(
  new URL("../app/settings/page.tsx", import.meta.url),
  "utf8"
);
const homePageSource = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
const globalsSource = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");

test("calendar feed creation failure reports create_failed instead of created", () => {
  assert.ok(feedActionsSource.includes('"created" | "revoked" | "create_failed"'));
  assert.match(
    feedActionsSource,
    /if \(!token\) \{[\s\S]*?redirectFeedLink\("create_failed", formData\);/
  );
  assert.ok(subscriptionMenuSource.includes('feedStatus === "create_failed"'));
  assert.ok(subscriptionMenuSource.includes('t("calendar.feed.flash.create_failed")'));
  assert.match(
    subscriptionMenuSource,
    /feedStatus === "create_failed" \? \([\s\S]*?border-red-300[\s\S]*?\)/
  );
});

test("homepage token creation failure reports homepage-token-failed", () => {
  assert.ok(
    homepageTokenSource.includes(
      'token ? "homepage-token-created" : "homepage-token-failed"'
    )
  );
  assert.ok(settingsPageSource.includes('"homepage-token-failed"'));
  assert.ok(settingsPageSource.includes('t("settings.homepageToken.failed")'));
});

test("settings save maps failed writes to per-card failure targets", () => {
  assert.ok(settingsActionsSource.includes("FAILED_SETTINGS_TARGETS"));
  for (const pair of [
    ['"steam-save": "steam-save-failed"'],
    ['"steam-remove": "steam-remove-failed"'],
    ['"store-save": "store-save-failed"'],
    ['"store-remove": "store-remove-failed"'],
    ['"proxy-save": "proxy-save-failed"'],
    ['"proxy-remove": "proxy-remove-failed"'],
  ]) {
    assert.ok(settingsActionsSource.includes(pair[0]));
  }
  assert.ok(settingsActionsSource.includes("if (!ok) saveFailed = true;"));
  assert.ok(
    settingsActionsSource.includes(
      'savedTarget = FAILED_SETTINGS_TARGETS[savedTarget] ?? "settings-save-failed";'
    )
  );

  for (const target of [
    "steam-save-failed",
    "steam-remove-failed",
    "store-save-failed",
    "store-remove-failed",
    "proxy-save-failed",
    "proxy-remove-failed",
    "settings-save-failed",
  ]) {
    assert.ok(settingsPageSource.includes(`"${target}"`), `settings page missing ${target}`);
  }
  assert.equal(
    (settingsPageSource.match(/settings-applied-failed/g) ?? []).length,
    7
  );
  assert.ok(settingsPageSource.includes('savedTarget === "settings-save-failed"'));
  assert.ok(settingsPageSource.includes('t("settings.save.failed")'));
});

test("settings save clears store region and proxy when their fields are empty", () => {
  assert.ok(settingsActionsSource.includes("if (hasStoreCc) updates.storeCc = storeCc ?? null;"));
  assert.match(
    settingsActionsSource,
    /if \(!proxyUrl\) \{\s*updates\.proxyUrl = null;\s*\} else if \(!normalizeProxyUrl\(proxyUrl\)\)/
  );
  assert.ok(!settingsActionsSource.includes("if (storeCc) updates.storeCc = storeCc;"));
});

test("onboarding save and remove failures redirect to failure targets", () => {
  assert.equal(
    (onboardingActionsSource.match(/entryRedirect\(`\$\{target\}-failed`\)/g) ?? []).length,
    2
  );
  assert.ok(onboardingActionsSource.includes('logDebug("onboarding.action.save_failed"'));
  assert.ok(onboardingActionsSource.includes('logDebug("onboarding.action.remove_failed"'));
  assert.ok(
    onboardingActionsSource.includes("return { storeCc: settings.storeCc ?? null };") &&
      onboardingActionsSource.includes("return { proxyUrl: settings.proxyUrl ?? null };") &&
      onboardingActionsSource.includes(
        "return settings.steamApiKey ? { steamApiKey: settings.steamApiKey } : {};"
      )
  );
  assert.match(
    onboardingActionsSource,
    /if \(!ok\) \{[\s\S]*?return redirect\(entryRedirect\(`\$\{target\}-failed`\)\);\s*\}\s*await clearPendingOnboardingSettings\(\);/
  );

  for (const target of [
    "steam-save-failed",
    "steam-remove-failed",
    "store-save-failed",
    "store-remove-failed",
    "proxy-save-failed",
    "proxy-remove-failed",
  ]) {
    assert.ok(homePageSource.includes(`"${target}"`), `home page missing ${target}`);
  }
  assert.equal((homePageSource.match(/settings-applied-failed/g) ?? []).length, 6);
});

test("bridge redeploy guards concurrent deploys and reports save failures", () => {
  assert.ok(bridgeActionsSource.includes("runRedeployBridgeAction"));
  assert.ok(bridgeActionsSource.includes('logDebug("bridge.redeploy.in_progress")'));
  assert.match(
    bridgeActionsSource,
    /export async function redeployBridgeAction[\s\S]*?activeDeploys\.has\(session\.steamId\)[\s\S]*?activeDeploys\.add\(session\.steamId\);[\s\S]*?runRedeployBridgeAction\(/
  );
  assert.ok(bridgeActionsSource.includes('logDebug("bridge.redeploy.save_failed")'));
  assert.ok(
    bridgeActionsSource.includes("redeploy failed (save_failed): could not store bridge settings")
  );
  assert.match(
    bridgeActionsSource,
    /bridge\.redeploy\.save_failed[\s\S]*?redirectBridge\("save_failed", formData\)/
  );
});

test("blacklist unblock failure keeps the list and shows an inline error", () => {
  assert.ok(blacklistSource.includes("const [saveError, setSaveError] = useState(false);"));
  assert.ok(blacklistSource.includes("setSaveError(false);"));
  assert.match(blacklistSource, /catch \{\s*setSaveError\(true\);\s*setSaving\(false\);\s*\}/);
  assert.ok(!/catch \{\s*setState\("failed"\);\s*setSaving\(false\);/.test(blacklistSource));
  assert.ok(blacklistSource.includes('t("settings.blacklist.unblockFailed")'));
});

test("failure feedback keys exist in both dictionaries and failed flashes are styled red", () => {
  const requiredKeys = [
    "settings.save.failed",
    "settings.homepageToken.failed",
    "calendar.feed.flash.create_failed",
    "settings.blacklist.unblockFailed",
  ];
  const dictionaries = ["en", "ru"].map((lang) =>
    JSON.parse(readFileSync(new URL(`../i18n/${lang}.json`, import.meta.url), "utf8")) as Record<
      string,
      unknown
    >
  );
  for (const dictionary of dictionaries) {
    for (const key of requiredKeys) {
      assert.ok(typeof dictionary[key] === "string" && dictionary[key], `missing ${key}`);
    }
  }

  assert.match(
    globalsSource,
    /body:has\(\.settings-page\) \.settings-applied-failed \{\s*color: #dc2626;/
  );
  assert.match(
    globalsSource,
    /html\.dark body:has\(\.settings-page\) \.settings-applied-failed \{\s*color: #f87171;/
  );
  assert.match(
    globalsSource,
    /body:has\(\.onboarding-page\) \.settings-applied-failed \{\s*color: #dc2626;/
  );
  assert.match(
    globalsSource,
    /html\.dark body:has\(\.onboarding-page\) \.settings-applied-failed \{\s*color: #f87171;/
  );
});