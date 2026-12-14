import { processSingleton } from "./process-singleton.ts";
import "server-only";
import { cacheGet, cacheSet } from "./cache-store";
import {
  EARLY_ACCESS_NEGATIVE_TTL_MS,
  earlyAccessOwnedCachePrefix,
  applyEarlyAccessDetails,
  earlyAccessStoreCc,
  normalizeEarlyAccessGame,
  type EarlyAccessGame,
  type EarlyAccessSessionResult,
} from "./early-access-core.ts";
import { keyHash } from "./key-hash.ts";
import { logDebug, sanitizeDebugError } from "./debug";
import { getOwnedGames, getAppDetails, type AppDetails } from "./steam";
import { getEarlyAccessStatusBatch } from "./early-access-getitems";
import { applyGetItemsToGame } from "./early-access-getitems-core.ts";
import type { SteamSession } from "./types";

const EARLY_ACCESS_OWNED_TTL_MS = 10 * 60 * 1000;
const pendingSessionResults = processSingleton("earlyAccess.pendingSession", () => new Map<string, Promise<EarlyAccessSessionResult>>());

export interface EarlyAccessFetchOptions {
  refresh?: boolean;
}

function earlyAccessSessionCacheKey(steamId: string, apiKey: string, storeCc: string): string {
  return `${earlyAccessOwnedCachePrefix(steamId)}:${keyHash(apiKey)}:${storeCc}`;
}

function sortEarlyAccessGames(games: EarlyAccessGame[]): EarlyAccessGame[] {
  return [...games].sort((a, b) => {
    const playtime = (b.playtimeForever ?? 0) - (a.playtimeForever ?? 0);
    if (playtime !== 0) return playtime;
    return a.name.localeCompare(b.name);
  });
}

function createInProgressSessionResult(storeCc: string): EarlyAccessSessionResult {
  return {
    ready: false,
    reason: "in_progress",
    storeCc,
    games: [],
    indexedCount: 0,
    checkedAt: 0,
    partial: true,
  };
}

type EarlyAccessSessionAuth =
  | { ok: false; result: EarlyAccessSessionResult }
  | { ok: true; steamId: string; apiKey: string; storeCc: string };

async function loadEarlyAccessDetailsMap(
  steamId: string,
  storeCc: string,
  appids: readonly number[]
): Promise<Map<number, AppDetails | null>> {
  if (appids.length === 0) return new Map();
  try {
    return await getAppDetails([...appids], {
      concurrency: 3,
      priority: "low",
      storeCc,
      steamId,
    });
  } catch (error) {
    logDebug("earlyAccess.details.failed", {
      targets: appids.length,
      error: sanitizeDebugError(error),
    });
    return new Map();
  }
}

function sessionAuthResult(session: SteamSession | null): EarlyAccessSessionAuth {
  const storeCc = earlyAccessStoreCc(session?.storeCc);
  const steamId = session?.steamId;
  if (!steamId) {
    return {
      ok: false,
      result: {
        ready: false,
        reason: "signed_out",
        storeCc,
        games: [],
        indexedCount: 0,
        checkedAt: 0,
        partial: false,
      },
    };
  }

  const apiKey = session?.apiKey;
  if (!apiKey) {
    return {
      ok: false,
      result: {
        ready: false,
        reason: "no_api_key",
        storeCc,
        games: [],
        indexedCount: 0,
        checkedAt: 0,
        partial: false,
      },
    };
  }

  return { ok: true, storeCc, steamId, apiKey };
}

/**
 * Checks every owned game through IStoreBrowseService/GetItems
 * (release.is_early_access), 200 appids per request on api.steampowered.com.
 */
async function buildEarlyAccessGetItemsResult(
  session: { steamId: string; apiKey: string },
  storeCc: string
): Promise<EarlyAccessSessionResult> {
  let ownedGames: Awaited<ReturnType<typeof getOwnedGames>>;
  try {
    ownedGames = await getOwnedGames(session.steamId, session.apiKey, keyHash(session.apiKey));
  } catch (error) {
    logDebug("earlyAccess.ownedGames.failed", {
      hasSteamId: true,
      hasApiKey: true,
      error: sanitizeDebugError(error),
    });
    return {
      ready: false,
      reason: "steam_api",
      storeCc,
      games: [],
      indexedCount: 0,
      checkedAt: 0,
      partial: false,
    };
  }

  const statuses = await getEarlyAccessStatusBatch(
    ownedGames.map((game) => game.appid),
    storeCc
  );

  let checked = 0;
  const games: EarlyAccessGame[] = [];
  for (const owned of ownedGames) {
    const item = statuses.get(owned.appid);
    if (!item || item.earlyAccess === null) continue;
    checked += 1;
    if (item.earlyAccess) games.push(applyGetItemsToGame(normalizeEarlyAccessGame(owned), item));
  }

  if (ownedGames.length > 0 && checked === 0) {
    throw new Error("Steam GetItems returned no usable items");
  }

  const detailsByAppid = await loadEarlyAccessDetailsMap(
    session.steamId,
    storeCc,
    games.map((game) => game.appid)
  );
  let enriched = 0;
  const enrichedGames = games.map((game) => {
    const next = applyEarlyAccessDetails(game, detailsByAppid.get(game.appid));
    if (next !== game) enriched += 1;
    return next;
  });
  logDebug("earlyAccess.details.applied", { targets: games.length, enriched });

  const total = ownedGames.length;
  const partial = checked < total;
  return {
    ready: true,
    storeCc,
    games: sortEarlyAccessGames(enrichedGames),
    indexedCount: enrichedGames.length,
    checkedAt: Date.now(),
    partial,
  };
}

function startEarlyAccessSessionBuild(
  cacheKey: string,
  session: { steamId: string; apiKey: string },
  storeCc: string
): Promise<EarlyAccessSessionResult> {
  const inflight = pendingSessionResults.get(cacheKey);
  if (inflight) return inflight;

  const promise = (async () => {
    try {
      const result = await buildEarlyAccessGetItemsResult(session, storeCc);
      await cacheSet(
        cacheKey,
        result,
        result.ready ? EARLY_ACCESS_OWNED_TTL_MS : EARLY_ACCESS_NEGATIVE_TTL_MS
      );
      return result;
    } catch (error) {
      const failed: EarlyAccessSessionResult = {
        ready: false,
        reason: "error",
        storeCc,
        games: [],
        indexedCount: 0,
        checkedAt: 0,
        partial: true,
      };
      await cacheSet(cacheKey, failed, EARLY_ACCESS_NEGATIVE_TTL_MS);
      logDebug("earlyAccess.session.failed", {
        storeCc,
        error: sanitizeDebugError(error),
      });
      return failed;
    } finally {
      pendingSessionResults.delete(cacheKey);
    }
  })();

  pendingSessionResults.set(cacheKey, promise);
  return promise;
}

export async function getEarlyAccessSessionSnapshot(
  session: SteamSession | null,
  options: EarlyAccessFetchOptions = {}
): Promise<EarlyAccessSessionResult> {
  const auth = sessionAuthResult(session);
  if (!auth.ok) return auth.result;

  const cacheKey = earlyAccessSessionCacheKey(auth.steamId, auth.apiKey, auth.storeCc);

  if (!options.refresh) {
    const cached = await cacheGet<EarlyAccessSessionResult>(cacheKey);
    if (cached) {
      if (cached.ready) return cached;
      if (cached.reason && cached.reason !== "in_progress") return cached;
    }
  }

  void startEarlyAccessSessionBuild(cacheKey, { steamId: auth.steamId, apiKey: auth.apiKey }, auth.storeCc).catch(
    () => undefined
  );

  return createInProgressSessionResult(auth.storeCc);
}

export async function getEarlyAccessSessionResult(
  session: SteamSession | null,
  options: EarlyAccessFetchOptions = {}
): Promise<EarlyAccessSessionResult> {
  const auth = sessionAuthResult(session);
  if (!auth.ok) return auth.result;

  const cacheKey = earlyAccessSessionCacheKey(auth.steamId, auth.apiKey, auth.storeCc);

  if (!options.refresh) {
    const cached = await cacheGet<EarlyAccessSessionResult>(cacheKey);
    if (cached) {
      if (cached.ready) return cached;
      if (cached.reason && cached.reason !== "in_progress") return cached;
    }
  }

  return startEarlyAccessSessionBuild(cacheKey, { steamId: auth.steamId, apiKey: auth.apiKey }, auth.storeCc);
}