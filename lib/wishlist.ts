import { processSingleton } from "./process-singleton.ts";
import "server-only";
import { getAppDetails } from "./steam";
import { normalizeSteamStoreCc } from "./store-cc.ts";
import { proxiedFetch } from "./proxy.ts";
import {
  WISHLIST_CACHE_TTL_MS,
  WISHLIST_SOFT_CACHE_TTL_MS,
  unwrapWishlistCacheEntry,
  wishlistCacheKey,
  wishlistStoreCcHash,
  wrapWishlistCacheEntry,
  type WishlistCacheRead,
} from "./wishlist-cache-core.ts";
import { cacheGet, cacheSet } from "./cache-store";
import { logDebug, sanitizeDebugError } from "./debug";
import type { AppDetails } from "./steam";
import {
  encodeWishlistRequest,
  isPrivateApiResult,
  parseFirstField1Varint,
  parseGetWishlistResponse,
  parseJsonCountResponse,
  parseJsonWishlistResponse,
  parseWishlistPageResult,
  shouldFetchWishlistPage,
  buildWishlistFinalizedItems,
  carryForwardMissingWishlistDetails,
  isCacheableWishlistResult,
  needsWishlistAppDetails,
  wishlistApiAppidMap,
  wishlistFetchTimeoutMs,
  wishlistFinalizeAppids,
  wishlistPageItemMap,
  wishlistResultStatus,
} from "./wishlist-core";
import type {
  ApiWishlistItem,
  ApiWishlistResult,
  WishlistItem,
  WishlistResultStatus,
} from "./wishlist-core";

export type { ApiWishlistItem, ApiWishlistResult, WishlistItem } from "./wishlist-core";

export interface WishlistAppDetailsEntry {
  appid: number;
  details: AppDetails | null;
}

export interface WishlistResult {
  items: WishlistItem[];
  private: boolean;
  totalKnown?: number;
  details?: WishlistAppDetailsEntry[];
  status?: WishlistResultStatus;
}

function withWishlistStatus(result: WishlistResult): WishlistResult {
  return { ...result, status: result.status ?? wishlistResultStatus(result) };
}

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const API_BASE = "https://api.steampowered.com";
const API_ORIGIN = "https://store.steampowered.com";
const MAX_EXTRA_WISHLIST_METADATA = 250;

async function fetchWishlistJsonMethod(
  steamId: string,
  method: "GetWishlistItemCount" | "GetWishlist"
): Promise<{ ok: boolean; private: boolean; data: unknown }> {
  try {
    const params = new URLSearchParams({ steamid: steamId });
    const res = await proxiedFetch(`${API_BASE}/IWishlistService/${method}/v1?${params}`, {
      headers: {
        "User-Agent": UA,
        Accept: "application/json",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(wishlistFetchTimeoutMs()),
    });
    const eresultHeader = res.headers.get("x-eresult");
    const eresult = eresultHeader === null ? null : Number(eresultHeader);
    let data: unknown = null;
    try {
      data = await res.json();
    } catch (error) {
      logDebug("wishlist.jsonMethod.json_parse_failed", {
        method,
        status: res.status,
        error: sanitizeDebugError(error),
      });
      data = null;
    }
    return {
      ok: res.ok && data !== null && (eresult === null || eresult === 1),
      private: isPrivateApiResult(res.status, eresult),
      data,
    };
  } catch (error) {
    logDebug("wishlist.jsonMethod.failed", {
      method,
      error: sanitizeDebugError(error),
    });
    return { ok: false, private: false, data: null };
  }
}

async function fetchWishlistApiMethod(
  steamId: string,
  method: "GetWishlistItemCount" | "GetWishlist"
): Promise<{ ok: boolean; private: boolean; body: Buffer }> {
  try {
    const params = new URLSearchParams({
      origin: API_ORIGIN,
      input_protobuf_encoded: encodeWishlistRequest(steamId),
    });
    const res = await proxiedFetch(`${API_BASE}/IWishlistService/${method}/v1?${params}`, {
      headers: {
        "User-Agent": UA,
        Accept: "application/octet-stream",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(wishlistFetchTimeoutMs()),
    });
    const body = Buffer.from(await res.arrayBuffer());
    const eresultHeader = res.headers.get("x-eresult");
    const eresult = eresultHeader === null ? null : Number(eresultHeader);
    return {
      ok: res.ok && eresult === 1,
      private: isPrivateApiResult(res.status, eresult),
      body,
    };
  } catch (error) {
    logDebug("wishlist.protobufMethod.failed", {
      method,
      error: sanitizeDebugError(error),
    });
    return { ok: false, private: false, body: Buffer.alloc(0) };
  }
}

async function fetchWishlistApi(steamId: string): Promise<ApiWishlistResult> {
  const jsonStart = Date.now();
  const [countJson, listJson] = await Promise.all([
    fetchWishlistJsonMethod(steamId, "GetWishlistItemCount"),
    fetchWishlistJsonMethod(steamId, "GetWishlist"),
  ]);
  const jsonItems = listJson.ok ? parseJsonWishlistResponse(listJson.data) : [];
  const jsonCount = countJson.ok ? parseJsonCountResponse(countJson.data) : null;
  const jsonUsable =
    jsonItems.length > 0 || (countJson.ok && listJson.ok && (jsonCount ?? 0) === 0);

  logDebug("wishlist.jsonResult", {
    ms: Date.now() - jsonStart,
    jsonItemCount: jsonItems.length,
    jsonCount,
    jsonUsable,
    countOk: countJson.ok,
    listOk: listJson.ok,
    private: countJson.private || listJson.private,
  });

  if (jsonUsable) {
    return {
      ok: listJson.ok,
      private: countJson.private || listJson.private,
      items: jsonItems,
      count: jsonCount ?? (jsonItems.length > 0 ? jsonItems.length : null),
    };
  }

  if (countJson.private || listJson.private) {
    return {
      ok: false,
      private: true,
      items: [],
      count: jsonCount,
    };
  }

  if (jsonCount !== null) {
    const listRes = await fetchWishlistApiMethod(steamId, "GetWishlist");
    return {
      ok: listRes.ok,
      private: listRes.private,
      items: listRes.ok ? parseGetWishlistResponse(listRes.body) : [],
      count: jsonCount,
    };
  }

  const [countRes, listRes] = await Promise.all([
    fetchWishlistApiMethod(steamId, "GetWishlistItemCount"),
    fetchWishlistApiMethod(steamId, "GetWishlist"),
  ]);
  return {
    ok: listRes.ok,
    private: countRes.private || listRes.private,
    items: listRes.ok ? parseGetWishlistResponse(listRes.body) : [],
    count: countRes.ok ? parseFirstField1Varint(countRes.body) : null,
  };
}

async function finalizeApiWishlist(
  apiItems: ApiWishlistItem[],
  totalCount: number,
  pageItems: WishlistItem[],
  steamId: string,
  storeCc?: string | null,
  refresh = false
): Promise<WishlistResult> {
  const normalizedStoreCc = normalizeSteamStoreCc(storeCc);
  const apiMap = wishlistApiAppidMap(apiItems);
  const pageMap = wishlistPageItemMap(pageItems);
  const sourceAppids = wishlistFinalizeAppids(apiMap, pageMap);
  const enrichAppids = sourceAppids.filter((appid) =>
    needsWishlistAppDetails(appid, apiMap.size > 0, pageMap.get(appid))
  );
  const details =
    enrichAppids.length > 0
      ? await getAppDetails(enrichAppids, {
          limit: Math.min(enrichAppids.length, MAX_EXTRA_WISHLIST_METADATA),
          storeCc: normalizedStoreCc,
          steamId,
          refresh,
        })
      : new Map<number, AppDetails | null>();

  const items = buildWishlistFinalizedItems(sourceAppids, pageMap, details);

  const detailsEntries: WishlistAppDetailsEntry[] = [];
  for (const [appid, detail] of details) {
    detailsEntries.push({ appid, details: detail });
  }

  return withWishlistStatus({
    items,
    private: false,
    totalKnown: Math.max(totalCount, items.length) || undefined,
    details: detailsEntries.length > 0 ? detailsEntries : undefined,
  });
}

const pendingWishlist = processSingleton("pendingWishlist", () => new Map<string, Promise<WishlistResult>>());

function getCachedWishlist(
  steamId: string,
  storeCcHash?: string
): Promise<WishlistCacheRead<WishlistResult> | undefined> {
  return cacheGet<unknown>(wishlistCacheKey(steamId, storeCcHash)).then((raw) =>
    unwrapWishlistCacheEntry<WishlistResult>(raw)
  );
}

function setCachedWishlist(
  steamId: string,
  storeCcHash: string | undefined,
  result: WishlistResult
): Promise<void> {
  return cacheSet(
    wishlistCacheKey(steamId, storeCcHash),
    wrapWishlistCacheEntry(result, WISHLIST_SOFT_CACHE_TTL_MS),
    WISHLIST_CACHE_TTL_MS
  );
}

const pendingWishlistBackground = processSingleton(
  "pendingWishlistBackground",
  () => new Map<string, Promise<void>>()
);

function refreshWishlistInBackground(
  pendingKey: string,
  steamId: string,
  storeCc: string | null | undefined
): void {
  if (pendingWishlist.has(pendingKey) || pendingWishlistBackground.has(pendingKey)) return;

  const storeCcHash = wishlistStoreCcHash(storeCc);
  const promise = fetchWishlistUncached(steamId, normalizeSteamStoreCc(storeCc))
    .then((result) => withWishlistStatus(result))
    .then(async (result) => {
      if (isCacheableWishlistResult(result)) {
        await setCachedWishlist(steamId, storeCcHash, result);
      }
    })
    .catch((error) => {
      logDebug("wishlist.backgroundRefresh.failed", {
        error: sanitizeDebugError(error),
      });
    })
    .finally(() => {
      pendingWishlistBackground.delete(pendingKey);
    });
  pendingWishlistBackground.set(pendingKey, promise);
}

export interface WishlistCacheHit {
  result: WishlistResult;
  state: "fresh" | "stale";
}

/** Cache-only read: a soft-expired entry is still served and schedules one deduped background refresh. */
export async function readCachedWishlist(
  steamId: string,
  storeCc?: string | null
): Promise<WishlistCacheHit | undefined> {
  const storeCcHash = wishlistStoreCcHash(storeCc);
  const cached = await getCachedWishlist(steamId, storeCcHash);
  if (!cached || !isCacheableWishlistResult(cached.value)) return undefined;

  if (cached.state === "stale") {
    refreshWishlistInBackground(
      wishlistCacheKey(steamId, storeCcHash),
      steamId,
      storeCc
    );
  }

  return { result: cached.value, state: cached.state };
}

export interface FetchWishlistOptions {
  refresh?: boolean;
}

export async function fetchWishlist(
  steamId: string,
  storeCc?: string | null,
  options: FetchWishlistOptions = {}
): Promise<WishlistResult> {
  const normalizedStoreCc = normalizeSteamStoreCc(storeCc);
  const storeCcHash = wishlistStoreCcHash(storeCc);
  const pendingKey = wishlistCacheKey(steamId, storeCcHash);
  if (options.refresh !== true) {
    const cached = await getCachedWishlist(steamId, storeCcHash);
    if (cached !== undefined && isCacheableWishlistResult(cached.value)) {
      if (cached.state === "stale") {
        refreshWishlistInBackground(pendingKey, steamId, normalizedStoreCc);
      }
      return cached.value;
    }
  }

  const inflight = pendingWishlist.get(pendingKey);
  if (inflight) return inflight;

  const uncachedStart = Date.now();
  const promise = fetchWishlistUncached(steamId, normalizedStoreCc, options.refresh === true)
    .then((result) => withWishlistStatus(result))
    .finally(() => {
      pendingWishlist.delete(pendingKey);
    });
  pendingWishlist.set(pendingKey, promise);
  const result = await promise;
  logDebug("wishlist.total", {
    ms: Date.now() - uncachedStart,
    items: result.items.length,
    private: result.private,
    totalKnown: result.totalKnown ?? null,
    status: result.status ?? null,
    hasStoreCc: Boolean(normalizedStoreCc),
  });
  if (isCacheableWishlistResult(result)) {
    await setCachedWishlist(steamId, storeCcHash, result);
  }
  return result;
}

async function fetchWishlistUncached(
  steamId: string,
  storeCc?: string | null,
  refresh = false
): Promise<WishlistResult> {
  const previous = await getCachedWishlist(steamId, wishlistStoreCcHash(storeCc)).catch((error) => {
    logDebug("wishlist.carryForward.previousReadFailed", {
      error: sanitizeDebugError(error),
    });
    return undefined;
  });
  const result = await fetchWishlistUncachedRow(steamId, storeCc, refresh);
  return carryForwardMissingWishlistDetails(result, previous?.value);
}

async function fetchWishlistUncachedRow(
  steamId: string,
  storeCc?: string | null,
  refresh = false
): Promise<WishlistResult> {
  const emptyPage: WishlistResult = {
    items: [],
    private: false,
    totalKnown: undefined,
  };

  const apiStart = Date.now();
  const api = await fetchWishlistApi(steamId);
  logDebug("wishlist.phase.api", {
    ms: Date.now() - apiStart,
    ok: api.ok,
    private: api.private,
    items: api.items.length,
    count: api.count ?? null,
  });

  if (api.private && api.items.length === 0) {
    return {
      items: [],
      private: true,
      totalKnown: api.count ?? undefined,
      status: "private",
    };
  }

  if (shouldFetchWishlistPage(api)) {
    const pageStart = Date.now();
    const page = await fetchWishlistFromPage(steamId).catch((error) => {
      logDebug("wishlist.pageFetch.failed", { error: sanitizeDebugError(error) });
      return emptyPage;
    });
    logDebug("wishlist.phase.page", {
      ms: Date.now() - pageStart,
      skipped: false,
      items: page.items.length,
      private: page.private,
      totalKnown: page.totalKnown ?? null,
    });
    const finalizeStart = Date.now();
    const result = await finalizeApiWishlist(
      api.items,
      api.count ?? api.items.length,
      page.items,
      steamId,
      storeCc,
      refresh
    );
    logDebug("wishlist.phase.finalize", {
      ms: Date.now() - finalizeStart,
      items: result.items.length,
      details: result.details?.length ?? 0,
      totalKnown: result.totalKnown ?? null,
    });
    return result;
  }

  if (api.items.length > 0) {
    logDebug("wishlist.phase.page", {
      ms: 0,
      skipped: true,
      items: 0,
      private: false,
      totalKnown: api.count ?? null,
    });
    const finalizeStart = Date.now();
    const result = await finalizeApiWishlist(
      api.items,
      api.count ?? api.items.length,
      [],
      steamId,
      storeCc,
      refresh
    );
    logDebug("wishlist.phase.finalize", {
      ms: Date.now() - finalizeStart,
      items: result.items.length,
      details: result.details?.length ?? 0,
      totalKnown: result.totalKnown ?? null,
      pageSkipped: true,
    });
    return result;
  }

  if (api.ok && (api.count ?? 0) === 0) {
    return { items: [], private: false, totalKnown: 0, status: "empty" };
  }

  const pageStart = Date.now();
  const page = await fetchWishlistFromPage(steamId).catch((error) => {
      logDebug("wishlist.pageFetch.failed", { error: sanitizeDebugError(error) });
      return emptyPage;
    });
    logDebug("wishlist.phase.page", {
      ms: Date.now() - pageStart,
      skipped: false,
      items: page.items.length,
      private: page.private,
      totalKnown: page.totalKnown ?? null,
    });

  if (page.private) {
    return { items: [], private: true, totalKnown: page.totalKnown, status: "private" };
  }

  if (page.items.length === 0 && api.ok && (api.count ?? 0) === 0) {
    return { items: [], private: false, totalKnown: 0, status: "empty" };
  }

  const totalKnown = Math.max(page.totalKnown ?? 0, api.count ?? 0, page.items.length);
  return withWishlistStatus({
    items: page.items,
    private: page.private,
    totalKnown: totalKnown || undefined,
  });
}

async function fetchWishlistFromPage(steamId: string): Promise<WishlistResult> {
  const url = `https://store.steampowered.com/wishlist/profiles/${encodeURIComponent(steamId)}/`;
  const res = await proxiedFetch(url, {
    headers: { "User-Agent": UA, Accept: "text/html" },
    cache: "no-store",
    signal: AbortSignal.timeout(wishlistFetchTimeoutMs()),
  });

  if (res.status === 401 || res.status === 402 || res.status === 403) {
    logDebug("wishlist.pageFetch.private", { status: res.status });
    return { items: [], private: true };
  }

  if (!res.ok) {
    logDebug("wishlist.pageFetch.not_ok", { status: res.status });
    return { items: [], private: false };
  }

  const html = await res.text();
  const page = parseWishlistPageResult(html, steamId);

  return {
    items: page.items,
    private: page.private,
    totalKnown: page.totalKnown,
  };
}

export { parseWishlistDate } from "./wishlist-core";
