'use server';

import { redirect } from "next/navigation";
import { saveUserLang, type UserSettingsUpdate } from "@/lib/auth-store";
import { logDebug, sanitizeDebugError } from "@/lib/debug";
import {
  clearPendingOnboardingSettings,
  pendingSettingsFromFormData,
  savePendingOnboardingSettings,
  savePendingOnboardingSettingsFromFormData,
  type PendingOnboardingSettings,
} from "@/lib/onboarding";
import { setLangPreferenceCookie, setThemePreferenceCookie } from "@/lib/preference-cookies";
import { runWithProxyContext } from "@/lib/proxy";
import { ONBOARDING_TARGET_SET, type OnboardingTarget } from "@/lib/saved-targets";
import { requireSteamSession, saveSteamSession, updateSessionSettings } from "@/lib/session";
import { getSteamProfile } from "@/lib/steam";
import type { Lang } from "@/lib/types";

type PendingSettingsKey = keyof PendingOnboardingSettings;

const SAVE_TARGETS = new Set<string>(["steam-save", "store-save", "proxy-save"]);
const REMOVE_TARGETS = new Set<string>([
  "steam-remove",
  "store-remove",
  "proxy-remove",
]);

const REMOVE_TARGET_KEYS: Partial<Record<OnboardingTarget, PendingSettingsKey>> = {
  "steam-remove": "steamApiKey",
  "store-remove": "storeCc",
  "proxy-remove": "proxyUrl",
};

function getOnboardingTarget(formData: FormData, authenticated: boolean): OnboardingTarget {
  const raw = String(formData.get("onboardingTarget") ?? "").trim();
  if (ONBOARDING_TARGET_SET.has(raw)) return raw as OnboardingTarget;
  return authenticated ? "enter" : "sign-in";
}

function entryRedirect(savedTarget?: string): string {
  return savedTarget
    ? `/?entry=1&saved=${encodeURIComponent(savedTarget)}`
    : "/?entry=1";
}

function settingsToUpdates(settings: PendingOnboardingSettings): UserSettingsUpdate {
  const updates: UserSettingsUpdate = {};
  if (settings.steamApiKey) updates.steamApiKey = settings.steamApiKey;
  if (settings.storeCc) updates.storeCc = settings.storeCc;
  if (settings.proxyUrl) updates.proxyUrl = settings.proxyUrl;
  return updates;
}

function targetUpdates(
  settings: PendingOnboardingSettings,
  target: OnboardingTarget
): UserSettingsUpdate {
  if (target === "steam-save") {
    return settings.steamApiKey ? { steamApiKey: settings.steamApiKey } : {};
  }
  if (target === "store-save") {
    return { storeCc: settings.storeCc ?? null };
  }
  if (target === "proxy-save") {
    return { proxyUrl: settings.proxyUrl ?? null };
  }
  return settingsToUpdates(settings);
}

function withoutRemovedTarget(
  settings: PendingOnboardingSettings,
  target: OnboardingTarget
): PendingOnboardingSettings {
  const removedKey = REMOVE_TARGET_KEYS[target];
  if (!removedKey) return settings;

  const nextSettings = { ...settings };
  delete nextSettings[removedKey];
  return nextSettings;
}

async function loadMissingSteamProfile(
  session: Awaited<ReturnType<typeof requireSteamSession>>,
  updates: UserSettingsUpdate
): Promise<void> {
  if (!session?.steamId) return;
  const apiKey = typeof updates.steamApiKey === "string" ? updates.steamApiKey : session.apiKey;
  if (!apiKey || session.avatar) return;

  const proxyUrl =
    typeof updates.proxyUrl === "string" ? updates.proxyUrl : session.proxyUrl;

  try {
    const profile = await runWithProxyContext(proxyUrl, () =>
      getSteamProfile(session.steamId, apiKey)
    );
    if (!profile.avatar && !profile.displayName) return;

    await saveSteamSession({
      steamId: session.steamId,
      displayName: profile.displayName ?? session.displayName,
      avatar: profile.avatar ?? session.avatar,
      apiKey,
      storeCc: typeof updates.storeCc === "string" ? updates.storeCc : session.storeCc,
      proxyUrl,
    });
    logDebug("onboarding.action.avatar_loaded", {
      hasSteamId: true,
      hasAvatar: Boolean(profile.avatar),
      hasDisplayName: Boolean(profile.displayName),
    });
  } catch (error) {
    logDebug("onboarding.action.avatar_failed", { error: sanitizeDebugError(error) });
  }
}

async function applyOnboardingLang(formData: FormData, session: Awaited<ReturnType<typeof requireSteamSession>>): Promise<void> {
  const lang: Lang = String(formData.get("lang") ?? "") === "en" ? "en" : "ru";
  await setLangPreferenceCookie(lang);
  if (session) {
    await saveUserLang(session.steamId, lang);
  }
  logDebug("onboarding.action.lang_saved", { lang, sessionPresent: Boolean(session) });
}

async function applyOnboardingTheme(formData: FormData): Promise<void> {
  const preference = await setThemePreferenceCookie(String(formData.get("theme") ?? ""));
  logDebug("onboarding.action.theme_saved", {
    preference,
    cookiePresent: preference !== "system",
  });
}

export async function submitOnboardingSettings(formData: FormData): Promise<void> {
  const session = await requireSteamSession();
  const target = getOnboardingTarget(formData, Boolean(session));
  const pendingSettings = pendingSettingsFromFormData(formData);

  logDebug("onboarding.action.submit", {
    target,
    hasSession: Boolean(session),
    hasSteamKey: Boolean(pendingSettings.steamApiKey),
    hasStoreCc: Boolean(pendingSettings.storeCc),
  });

  if (target === "lang") {
    await applyOnboardingLang(formData, session);
    return redirect(entryRedirect(target));
  }

  if (target === "theme") {
    await applyOnboardingTheme(formData);
    return redirect(entryRedirect(target));
  }

  if (!session) {
    if (target === "sign-in" || target === "enter") {
      await savePendingOnboardingSettingsFromFormData(formData);
      return redirect("/auth/login");
    }

    if (SAVE_TARGETS.has(target)) {
      await savePendingOnboardingSettingsFromFormData(formData);
      return redirect(entryRedirect(target));
    }

    if (REMOVE_TARGETS.has(target)) {
      await savePendingOnboardingSettings(withoutRemovedTarget(pendingSettings, target));
      return redirect(entryRedirect(target));
    }

    return redirect(entryRedirect(target));
  }

  if (target === "sign-in") {
    return redirect("/calendar");
  }

  if (target === "enter") {
    const updates = settingsToUpdates(pendingSettings);
    if (Object.keys(updates).length > 0) {
      const ok = await updateSessionSettings(session, updates);
      if (ok && updates.steamApiKey) {
        await loadMissingSteamProfile(session, updates);
      }
    }

    await clearPendingOnboardingSettings();
    return redirect("/calendar");
  }

  if (SAVE_TARGETS.has(target)) {
    const updates = targetUpdates(pendingSettings, target);
    if (Object.keys(updates).length > 0) {
      const ok = await updateSessionSettings(session, updates);
      if (!ok) {
        logDebug("onboarding.action.save_failed", { target });
        return redirect(entryRedirect(`${target}-failed`));
      }
      if (updates.steamApiKey) {
        await loadMissingSteamProfile(session, updates);
      }
    }

    await clearPendingOnboardingSettings();
    return redirect(entryRedirect(target));
  }

  if (REMOVE_TARGETS.has(target)) {
    const removedKey = REMOVE_TARGET_KEYS[target];
    if (removedKey) {
      const updates: UserSettingsUpdate = {};
      updates[removedKey] = null;
      const ok = await updateSessionSettings(session, updates);
      if (!ok) {
        logDebug("onboarding.action.remove_failed", { target });
        return redirect(entryRedirect(`${target}-failed`));
      }
      await clearPendingOnboardingSettings();
    }
  }

  return redirect(entryRedirect(target));
}
