import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

const homePageSource = read("app/page.tsx");
const settingsPageSource = read("app/settings/page.tsx");
const onboardingActionSource = read("app/actions/onboarding.ts");
const langRouteSource = read("app/auth/lang/route.ts");
const themeRouteSource = read("app/theme/route.ts");
const storeCcSource = read("lib/store-cc.ts");
const savedTargetsSource = read("lib/saved-targets.ts");
const preferenceCookiesSource = read("lib/preference-cookies.ts");
const steamProfileSource = read("lib/steam-profile.ts");
const settingsActionSource = read("app/actions/settings.ts");
const callbackRouteSource = read("app/auth/callback/route.ts");
const authStoreSource = read("lib/auth-store.ts");

test("store region options are defined once in lib/store-cc", () => {
  assert.ok(storeCcSource.includes("export const STORE_CC_REGION_OPTIONS"));
  assert.ok(storeCcSource.includes("export function buildStoreCcOptions"));
  assert.ok(!homePageSource.includes("STORE_CC_REGION_OPTIONS"));
  assert.ok(!settingsPageSource.includes("STORE_CC_REGION_OPTIONS"));
  assert.ok(homePageSource.includes("buildStoreCcOptions(t, storeCc)"));
  assert.ok(settingsPageSource.includes("buildStoreCcOptions(t, currentStoreCc)"));
});

test("saved target sets and parsers have a single source in lib/saved-targets", () => {
  assert.ok(savedTargetsSource.includes("export const ONBOARDING_TARGETS"));
  assert.ok(savedTargetsSource.includes("export type OnboardingTarget"));
  assert.ok(savedTargetsSource.includes("export const ONBOARDING_TARGET_SET"));
  assert.ok(savedTargetsSource.includes("export const SETTINGS_SAVED_TARGETS"));
  assert.ok(savedTargetsSource.includes("export function parseSavedTarget"));
  assert.ok(!homePageSource.includes("ONBOARDING_SAVED_TARGETS"));
  assert.ok(!settingsPageSource.includes("SETTINGS_SAVED_TARGETS"));
  assert.ok(!onboardingActionSource.includes("VALID_TARGETS"));
  assert.ok(homePageSource.includes("parseSavedTarget(sp.saved)"));
  assert.ok(settingsPageSource.includes("parseSavedTarget(sp.saved)"));
  assert.ok(onboardingActionSource.includes("ONBOARDING_TARGET_SET.has(raw)"));
  assert.ok(onboardingActionSource.includes('import { ONBOARDING_TARGET_SET, type OnboardingTarget } from "@/lib/saved-targets";'));
});

test("preference cookie writes go through lib/preference-cookies", () => {
  assert.ok(preferenceCookiesSource.includes("export async function setLangPreferenceCookie"));
  assert.ok(preferenceCookiesSource.includes("export async function setThemePreferenceCookie"));
  assert.ok(preferenceCookiesSource.includes("cookieStore.delete(THEME_COOKIE)"));
  assert.ok(preferenceCookiesSource.includes("shouldUseSecureSessionCookie(await headers())"));

  assert.ok(langRouteSource.includes("setLangPreferenceCookie(lang)"));
  assert.ok(onboardingActionSource.includes("setLangPreferenceCookie(lang)"));
  for (const source of [langRouteSource, onboardingActionSource]) {
    assert.ok(!source.includes("LANG_COOKIE"));
  }

  assert.ok(themeRouteSource.includes('setThemePreferenceCookie(String(form.get("theme") ?? ""))'));
  assert.ok(onboardingActionSource.includes('setThemePreferenceCookie(String(formData.get("theme") ?? ""))'));
  for (const source of [themeRouteSource, onboardingActionSource]) {
    assert.ok(!source.includes("THEME_COOKIE"));
    assert.ok(!source.includes('from "next/headers"'));
  }
});

test("steam profile backfill uses one targeted helper without re-issuing sessions", () => {
  assert.ok(steamProfileSource.includes("export async function loadMissingSteamProfile"));
  assert.ok(steamProfileSource.includes("saveUserProfile(session.steamId"));
  assert.ok(!steamProfileSource.includes("saveSteamSession"));
  assert.ok(authStoreSource.includes("export async function saveUserProfile"));

  assert.ok(onboardingActionSource.includes('import { loadMissingSteamProfile } from "@/lib/steam-profile";'));
  assert.ok(!onboardingActionSource.includes("saveSteamSession"));
  assert.ok(settingsActionSource.includes("loadMissingSteamProfile(session,"));
  assert.ok(!settingsActionSource.includes("saveSteamSession"));

  assert.ok(callbackRouteSource.includes("saveSteamSession"));
});