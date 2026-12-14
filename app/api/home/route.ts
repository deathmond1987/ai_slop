import { NextResponse } from "next/server";
import {
  getSteamIdFromHomepageApiToken,
  getSteamSessionData,
  getUserPreferences,
} from "@/lib/auth-store";
import { getHomeStats } from "@/lib/home-stats";
import { logDebug, sanitizeDebugError } from "@/lib/debug";
import { runWithProxyContext } from "@/lib/proxy";
import { resolveRequestTz } from "@/lib/request-tz";
import type { IdentifiedSession } from "@/lib/types";

export const dynamic = "force-dynamic";

function bearerToken(request: Request): string | undefined {
  const header = request.headers.get("authorization");
  if (!header) return undefined;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  const token = match?.[1]?.trim();
  return token || undefined;
}

export async function GET(request: Request): Promise<NextResponse> {
  const token = bearerToken(request);
  if (!token) {
    return NextResponse.json({ error: "missing_bearer_token" }, { status: 401 });
  }

  const steamId = await getSteamIdFromHomepageApiToken(token);
  if (!steamId) {
    return NextResponse.json({ error: "invalid_token" }, { status: 401 });
  }

  const session = await getSteamSessionData(steamId);
  if (!session?.steamId) {
    return NextResponse.json({ error: "invalid_token" }, { status: 401 });
  }

  const identified: IdentifiedSession = {
    steamId: session.steamId,
    displayName: session.displayName,
    avatar: session.avatar,
    apiKey: session.apiKey,
    storeCc: session.storeCc,
    proxyUrl: session.proxyUrl,
  };

  const prefs = await getUserPreferences(steamId);
  const tz = await resolveRequestTz(prefs?.tzOffsetMinutes);
  try {
    const stats = await runWithProxyContext(identified.proxyUrl, () => getHomeStats(identified, tz));
    return NextResponse.json(stats);
  } catch (error) {
    logDebug("home.stats.failed", { error: sanitizeDebugError(error) });
    return NextResponse.json({ error: "stats_failed" }, { status: 500 });
  }
}