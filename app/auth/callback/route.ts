import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { collectSignedOpenIdParams, extractLoginState, LOGIN_STATE_COOKIE } from "@/lib/auth";
import { logDebug, sanitizeDebugError } from "@/lib/debug";
import { verifySteamOpenId } from "@/lib/openid-verify";
import {
  clearPendingOnboardingSettings,
  readPendingOnboardingSettings,
} from "@/lib/onboarding";
import { getSteamSession, saveSteamSession } from "@/lib/session";
import { runWithProxyContext } from "@/lib/proxy";
import { extractSteamIdFromOpenId, getSteamProfile } from "@/lib/steam";
import { getExternalOrigin, shouldUseSecureSessionCookie } from "@/lib/requestOrigin";

function redirectNoStore(url: string): NextResponse {
  return NextResponse.redirect(url, {
    headers: { "Cache-Control": "no-store" },
  });
}

export async function GET(req: NextRequest) {
  const origin = getExternalOrigin(req);
  const params = req.nextUrl.searchParams;
  logDebug("auth.callback.start", {
    mode: params.get("openid.mode") ?? undefined,
    hasReturnTo: Boolean(params.get("openid.return_to")),
    cookieSecure: shouldUseSecureSessionCookie(req.headers),
  });
  if (params.get("openid.mode") !== "id_res") {
    logDebug("auth.callback.bad_mode", { mode: params.get("openid.mode") ?? undefined });
    return redirectNoStore(`${origin}/auth/error?reason=bad_mode`);
  }

  const verifyBody = collectSignedOpenIdParams(params);
  const claimedId = params.get("openid.claimed_id") ?? "";
  const steamId = extractSteamIdFromOpenId(claimedId);
  if (!steamId) {
    logDebug("auth.callback.no_steam_id", {
      claimedIdLength: claimedId.length,
    });
    return redirectNoStore(`${origin}/auth/error?reason=no_steam_id`);
  }

  const [current, pending] = await Promise.all([getSteamSession(), readPendingOnboardingSettings()]);
  const verified = await runWithProxyContext(
    current?.proxyUrl ?? pending?.proxyUrl,
    () => verifySteamOpenId(verifyBody)
  );
  if (!verified.ok) {
    return redirectNoStore(`${origin}/auth/error?reason=${verified.failure}`);
  }

  const expectedState = req.cookies.get(LOGIN_STATE_COOKIE)?.value;
  const returnState = extractLoginState(params.get("openid.return_to"));
  if (!expectedState || !returnState || expectedState !== returnState) {
    logDebug("auth.callback.bad_state", {
      hasStateCookie: Boolean(expectedState),
      hasReturnState: Boolean(returnState),
    });
    return redirectNoStore(`${origin}/auth/error?reason=bad_state`);
  }

  const firstEntry = !current?.steamId;
  const sameUser = current?.steamId === steamId;
  const known = sameUser ? current : undefined;
  const steamApiKey = known?.apiKey ?? pending?.steamApiKey;
  const storeCc = known?.storeCc ?? pending?.storeCc;
  const proxyUrl = known?.proxyUrl ?? pending?.proxyUrl;
  let displayName = known?.displayName;
  let avatar = known?.avatar;

  if (!avatar) {
    try {
      const profile = await runWithProxyContext(proxyUrl, () =>
        getSteamProfile(steamId, steamApiKey)
      );
      displayName = profile.displayName ?? displayName;
      avatar = profile.avatar ?? avatar;
      logDebug("auth.callback.profile_lookup", {
        hasSteamId: true,
        hasApiKey: Boolean(steamApiKey),
        hasAvatar: Boolean(profile.avatar),
        hasDisplayName: Boolean(profile.displayName),
      });
    } catch (error) {
      logDebug("auth.callback.profile_failed", {
        hasSteamId: true,
        hasApiKey: Boolean(steamApiKey),
        error: sanitizeDebugError(error),
      });
    }
  }

  await saveSteamSession({
    steamId,
    displayName,
    avatar,
    apiKey: steamApiKey,
    storeCc,
    proxyUrl,
  });
  await clearPendingOnboardingSettings();
  logDebug("auth.callback.success", {
    hasSteamId: true,
    firstEntry,
    redirectCalendar: !firstEntry,
    redirectOnboarding: firstEntry,
    cookieSecure: shouldUseSecureSessionCookie(req.headers),
  });
  const response = redirectNoStore(firstEntry ? `${origin}/?entry=1` : `${origin}/calendar`);
  response.cookies.delete(LOGIN_STATE_COOKIE);
  return response;
}
