import "server-only";
import { saveUserProfile, type UserSettingsUpdate } from "./auth-store";
import { logDebug, sanitizeDebugError } from "./debug";
import { runWithProxyContext } from "./proxy";
import { getSteamProfile } from "./steam";
import type { IdentifiedSession } from "./types";

export async function loadMissingSteamProfile(
  session: IdentifiedSession | null,
  updates: UserSettingsUpdate = {}
): Promise<void> {
  if (!session?.steamId) return;
  const apiKey = typeof updates.steamApiKey === "string" ? updates.steamApiKey : session.apiKey;
  if (!apiKey || session.avatar) return;

  const proxyUrl = "proxyUrl" in updates ? updates.proxyUrl ?? undefined : session.proxyUrl;

  try {
    const profile = await runWithProxyContext(proxyUrl, () =>
      getSteamProfile(session.steamId, apiKey)
    );
    if (!profile.avatar && !profile.displayName) return;

    await saveUserProfile(session.steamId, {
      displayName: profile.displayName ?? session.displayName,
      avatar: profile.avatar ?? session.avatar,
    });
    logDebug("steamProfile.avatar_loaded", {
      hasAvatar: Boolean(profile.avatar),
      hasDisplayName: Boolean(profile.displayName),
    });
  } catch (error) {
    logDebug("steamProfile.avatar_failed", { error: sanitizeDebugError(error) });
  }
}