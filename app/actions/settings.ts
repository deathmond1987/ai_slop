"use server";
import { redirect } from "next/navigation";
import { type UserSettingsUpdate } from "@/lib/auth-store";
import { logDebug } from "@/lib/debug";
import { composeProxyUrl, normalizeProxyUrl } from "@/lib/proxy";
import { requireSteamSession, updateSessionSettings } from "@/lib/session";
import { loadMissingSteamProfile } from "@/lib/steam-profile";
import { normalizeSteamStoreCc } from "@/lib/store-cc";

const FAILED_SETTINGS_TARGETS: Record<string, string> = {
  "steam-save": "steam-save-failed",
  "steam-remove": "steam-remove-failed",
  "store-save": "store-save-failed",
  "store-remove": "store-remove-failed",
  "proxy-save": "proxy-save-failed",
  "proxy-remove": "proxy-remove-failed",
};

export async function saveSettings(formData: FormData) {
  const session = await requireSteamSession();
  if (!session) redirect("/auth/login");

  const steamApiKey = String(formData.get("steamApiKey") ?? "").trim();
  const storeCc = normalizeSteamStoreCc(String(formData.get("storeCc") ?? ""));
  const proxyUrl = String(formData.get("proxyUrl") ?? "").trim();
  const proxyUsername = String(formData.get("proxyUsername") ?? "").trim();
  const proxyPassword = String(formData.get("proxyPassword") ?? "");
  const remove = String(formData.get("remove") ?? "");
  const hasSteamApiKey = formData.has("steamApiKey");
  const hasStoreCc = formData.has("storeCc");
  const hasProxyUrl = formData.has("proxyUrl");

  const updates: UserSettingsUpdate = {};

  if (remove === "steam") {
    updates.steamApiKey = null;
  } else if (remove === "store") {
    updates.storeCc = null;
  } else if (remove === "proxy") {
    updates.proxyUrl = null;
  } else {
    if (steamApiKey) updates.steamApiKey = steamApiKey;
    if (hasStoreCc) updates.storeCc = storeCc ?? null;
    if (hasProxyUrl) {
      if (!proxyUrl) {
        updates.proxyUrl = null;
      } else if (!normalizeProxyUrl(proxyUrl)) {
        redirect(`/settings?saved=${encodeURIComponent("proxy-invalid")}`);
      } else {
        updates.proxyUrl = composeProxyUrl(proxyUrl, proxyUsername, proxyPassword);
      }
    }
  }

  const effectiveProxyUrl =
    "proxyUrl" in updates ? updates.proxyUrl ?? undefined : session.proxyUrl;

  let saveFailed = false;
  if (Object.keys(updates).length > 0) {
    logDebug("settings.save.request", {
      remove: remove || undefined,
      hasSteamKeyUpdate: "steamApiKey" in updates,
      hasStoreCcUpdate: "storeCc" in updates,
      hasProxyUpdate: "proxyUrl" in updates,
    });
    const ok = await updateSessionSettings(session, updates);
    logDebug("settings.save.result", { ok });
    if (!ok) saveFailed = true;

    if (ok && steamApiKey && !session.avatar) {
      await loadMissingSteamProfile(session, {
        steamApiKey,
        proxyUrl: effectiveProxyUrl,
      });
    }
  } else {
    logDebug("settings.save.no_updates", { remove: remove || undefined });
  }

  let savedTarget = "settings";
  if (remove === "steam") {
    savedTarget = "steam-remove";
  } else if (remove === "store") {
    savedTarget = "store-remove";
  } else if (remove === "proxy") {
    savedTarget = "proxy-remove";
  } else if (hasSteamApiKey) {
    savedTarget = "steam-save";
  } else if (hasStoreCc) {
    savedTarget = "store-save";
  } else if (hasProxyUrl) {
    savedTarget = "proxy-save";
  }

  if (saveFailed) {
    savedTarget = FAILED_SETTINGS_TARGETS[savedTarget] ?? "settings-save-failed";
  }

  redirect(`/settings?saved=${encodeURIComponent(savedTarget)}`);
}
