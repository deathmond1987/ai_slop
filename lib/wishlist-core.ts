import * as cheerio from "cheerio";
import { isValidAppid, parseAppid } from "./steam-app.ts";

export interface WishlistItem {
  appid: number;
  title: string;
  releaseDateText?: string;
  coverImage?: string;
}

export interface ApiWishlistItem {
  appid: number;
}

export interface ApiWishlistResult {
  ok: boolean;
  private: boolean;
  items: ApiWishlistItem[];
  count: number | null;
}

export interface WishlistFinalizeDetailsLike {
  name?: string;
  header_image?: string;
  release_date?: { date?: string };
}

export interface WishlistPageResult {
  items: WishlistItem[];
  private: boolean;
  totalKnown?: number;
}

export type WishlistResultStatus = "complete" | "empty" | "private" | "unknown";

export interface WishlistResultStatusLike {
  items?: readonly { appid?: unknown }[];
  details?: readonly { appid?: unknown }[];
  private?: boolean;
  totalKnown?: number | null;
  status?: WishlistResultStatus;
}

const STEAM_ASSET_BASE = "https://shared.fastly.steamstatic.com/store_item_assets/";
export const WISHLIST_PAGE_FALLBACK_DEFAULT_ENABLED = false;
const WISHLIST_FETCH_TIMEOUT_DEFAULT_MS = 10000;

function parseWishlistBooleanEnv(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  const normalized = value.trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(normalized)) return true;
  if (["0", "false", "no", "off"].includes(normalized)) return false;
  return fallback;
}

function parseWishlistTimeoutEnv(value: string | undefined, fallback: number): number {
  if (value === undefined) return fallback;
  const parsed = Number(value.trim());
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export function wishlistPageFallbackEnabled(): boolean {
  return parseWishlistBooleanEnv(
    process.env.WISHLIST_PAGE_FALLBACK_ENABLED,
    WISHLIST_PAGE_FALLBACK_DEFAULT_ENABLED
  );
}

export function wishlistFetchTimeoutMs(): number {
  return parseWishlistTimeoutEnv(
    process.env.WISHLIST_FETCH_TIMEOUT_MS,
    WISHLIST_FETCH_TIMEOUT_DEFAULT_MS
  );
}

export function shouldFetchWishlistPage(api: ApiWishlistResult): boolean {
  if (api.private && api.items.length === 0) return false;
  if (api.items.length > 0) return wishlistPageFallbackEnabled();
  if (api.ok && (api.count ?? 0) === 0) return false;
  return true;
}

function asWishlistResultStatus(value: unknown): WishlistResultStatus | undefined {
  return value === "complete" || value === "empty" || value === "private" || value === "unknown"
    ? value
    : undefined;
}

function statusAppid(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  }
  if (typeof value === "string" && /^\d+$/.test(value)) {
    const parsed = Number(value);
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
  }
  return null;
}

function countWishlistResultAppids(result: WishlistResultStatusLike): number {
  const appids = new Set<number>();
  for (const item of result.items ?? []) {
    const appid = statusAppid(item?.appid);
    if (appid !== null) appids.add(appid);
  }
  for (const entry of result.details ?? []) {
    const appid = statusAppid(entry?.appid);
    if (appid !== null) appids.add(appid);
  }
  return appids.size;
}

export function wishlistResultStatus(result: WishlistResultStatusLike | undefined): WishlistResultStatus {
  const explicit = asWishlistResultStatus(result?.status);
  if (explicit) return explicit;

  if (result?.private === true) return "private";

  const knownCount = countWishlistResultAppids(result ?? {});
  const totalKnown =
    result?.totalKnown !== undefined && result?.totalKnown !== null && Number.isFinite(result.totalKnown)
      ? result.totalKnown
      : undefined;

  if (knownCount === 0) {
    return totalKnown === 0 ? "empty" : "unknown";
  }

  if (totalKnown === undefined) return "complete";
  if (totalKnown <= 0) return "unknown";
  return knownCount >= totalKnown ? "complete" : "unknown";
}

export function isCacheableWishlistResult(result: WishlistResultStatusLike | undefined): boolean {
  return wishlistResultStatus(result) !== "unknown";
}

export function wishlistTotalGuardReason(result: WishlistResultStatusLike | undefined): string | undefined {
  const status = wishlistResultStatus(result);
  if (status === "private") return "wishlist_hidden";
  if (status === "unknown") return "wishlist_failed";
  return undefined;
}

export interface WishlistCarryDetailsEntryLike {
  appid?: unknown;
  details?: unknown;
}

export interface WishlistCarryResultLike {
  private?: boolean;
  details?: readonly WishlistCarryDetailsEntryLike[];
}

/** Keep previously cached app details for appids whose fresh lookup came back null (rate limits, transient Steam errors). */
export function carryForwardMissingWishlistDetails<T extends WishlistCarryResultLike>(
  fresh: T,
  fallback: WishlistCarryResultLike | undefined
): T {
  if (!fallback || fallback.private === true) return fresh;
  const freshDetails = fresh.details;
  const fallbackDetails = fallback.details;
  if (!freshDetails || freshDetails.length === 0) return fresh;
  if (!fallbackDetails || fallbackDetails.length === 0) return fresh;

  const carried = new Map<number, unknown>();
  for (const entry of fallbackDetails) {
    if (entry.details == null) continue;
    const appid = statusAppid(entry.appid);
    if (appid !== null && !carried.has(appid)) carried.set(appid, entry.details);
  }
  if (carried.size === 0) return fresh;

  let changed = false;
  const details = freshDetails.map((entry) => {
    if (entry.details != null) return entry;
    const appid = statusAppid(entry.appid);
    const carry = appid === null ? undefined : carried.get(appid);
    if (carry === undefined) return entry;
    changed = true;
    return { ...entry, details: carry };
  });
  return changed ? ({ ...fresh, details } as T) : fresh;
}

export interface WishlistAggregateGuardLike {
  wishlistPrivate?: boolean;
  wishlistStatus?: WishlistResultStatus;
  wishlistTotalKnown?: number | null;
}

export function aggregateWishlistGuardReason(
  aggregate: WishlistAggregateGuardLike | undefined,
  wishlist?: WishlistResultStatusLike
): string | undefined {
  if (!aggregate) return undefined;

  if (aggregate.wishlistPrivate || aggregate.wishlistStatus === "private") {
    return "wishlist_hidden";
  }
  if (aggregate.wishlistStatus === "complete" || aggregate.wishlistStatus === "empty") {
    return undefined;
  }
  if (aggregate.wishlistStatus === "unknown") {
    return "wishlist_failed";
  }
  if (!wishlist && (aggregate.wishlistTotalKnown ?? 0) > 0) {
    return "wishlist_failed";
  }
  return undefined;
}

export function wishlistPageItemMap(pageItems: WishlistItem[]): Map<number, WishlistItem> {
  const map = new Map<number, WishlistItem>();
  for (const item of pageItems) {
    if (isValidAppid(item.appid) && !map.has(item.appid)) {
      map.set(item.appid, item);
    }
  }
  return map;
}

export function wishlistApiAppidMap(apiItems: ApiWishlistItem[]): Map<number, ApiWishlistItem> {
  const map = new Map<number, ApiWishlistItem>();
  for (const item of apiItems) {
    if (isValidAppid(item.appid) && !map.has(item.appid)) {
      map.set(item.appid, item);
    }
  }
  return map;
}

export function wishlistFinalizeAppids(
  apiMap: Map<number, ApiWishlistItem>,
  pageMap: Map<number, WishlistItem>
): number[] {
  if (apiMap.size > 0) return Array.from(apiMap.keys());
  return Array.from(pageMap.keys());
}

export function needsWishlistAppDetails(
  appid: number,
  hasApiItems: boolean,
  pageItem: WishlistItem | undefined
): boolean {
  if (!hasApiItems) return true;
  const fallbackTitle = `App ${appid}`;
  if (!pageItem || pageItem.title === fallbackTitle) return true;
  if (!pageItem.coverImage) return true;
  return !pageItem.releaseDateText;
}

export function buildWishlistFinalizedItems<T extends WishlistFinalizeDetailsLike>(
  appids: number[],
  pageMap: Map<number, WishlistItem>,
  details: Map<number, T | null | undefined>
): WishlistItem[] {
  return appids.map((appid) => {
    const pageItem = pageMap.get(appid);
    const detail = details.get(appid);
    const fallbackTitle = `App ${appid}`;
    const title =
      pageItem && pageItem.title && pageItem.title !== fallbackTitle
        ? pageItem.title
        : detail?.name || fallbackTitle;
    return {
      appid,
      title,
      coverImage: pageItem?.coverImage || detail?.header_image,
      releaseDateText: pageItem?.releaseDateText || detail?.release_date?.date,
    };
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function parseQueries(html: string): Record<string, unknown>[] {
  const $ = cheerio.load(html);
  const element = $("#valve-ssr-data");
  const raw = element.text().trim() || element.html() || element.attr("data-valve-ssr-data");
  if (!raw) return [];

  let ssr: unknown;
  try {
    ssr = JSON.parse(raw);
  } catch {
    return [];
  }

  const renderContext = isRecord(ssr) ? ssr.renderContext : undefined;
  if (!isRecord(renderContext)) return [];

  let queryData: unknown;
  if (typeof renderContext.queryData === "string") {
    try {
      queryData = JSON.parse(renderContext.queryData);
    } catch {
      return [];
    }
  } else {
    queryData = renderContext.queryData;
  }

  if (!isRecord(queryData) || !Array.isArray(queryData.queries)) return [];
  return queryData.queries.filter(isRecord);
}

function queryName(query: Record<string, unknown>): string {
  return Array.isArray(query.queryKey) && typeof query.queryKey[0] === "string"
    ? query.queryKey[0]
    : "";
}

function querySlot(query: Record<string, unknown>, index: number): string | undefined {
  if (!Array.isArray(query.queryKey)) return undefined;
  const value = query.queryKey[index];
  return typeof value === "string" || typeof value === "number" ? String(value) : undefined;
}

function getQueryState(query: Record<string, unknown>): Record<string, unknown> | null {
  return isRecord(query.state) ? query.state : null;
}

interface WishlistPageQueryIndex {
  wishlistQuery?: Record<string, unknown>;
  countQuery?: Record<string, unknown>;
  storeItemQueries: Map<string, Record<string, unknown>>;
}

function storeItemCacheKey(appid: number, part: string): string {
  return `${appid}:${part}`;
}

function appidFromAppSlot(value: unknown): number | null {
  if (typeof value !== "string" || !value.startsWith("app_")) return null;
  return parseAppid(value.slice(4)) ?? null;
}

function buildWishlistPageQueryIndex(
  queries: Record<string, unknown>[],
  steamId: string
): WishlistPageQueryIndex {
  const index: WishlistPageQueryIndex = {
    storeItemQueries: new Map<string, Record<string, unknown>>(),
  };

  for (const query of queries) {
    const name = queryName(query);
    const slot1 = querySlot(query, 1);

    if (!index.wishlistQuery && name === "WishlistSortedFiltered" && slot1 === steamId) {
      index.wishlistQuery = query;
    }

    if (!index.countQuery && name === "wishlistitemcount" && slot1 === steamId) {
      index.countQuery = query;
    }

    if (name === "StoreItem") {
      const appid = appidFromAppSlot(slot1);
      const part = querySlot(query, 2);
      if (appid !== null && part) {
        const key = storeItemCacheKey(appid, part);
        if (!index.storeItemQueries.has(key)) {
          index.storeItemQueries.set(key, query);
        }
      }
    }
  }

  return index;
}

function getQueryData(query: Record<string, unknown> | undefined): Record<string, unknown> | null {
  if (!query) return null;
  const state = getQueryState(query);
  if (!state || state.status === "error") return null;
  return isRecord(state.data) ? state.data : null;
}

function getWishlistItems(
  query: Record<string, unknown> | undefined
): Record<string, unknown>[] {
  if (!query) return [];
  const state = getQueryState(query);
  if (!state || state.status !== "success") return [];
  if (!isRecord(state.data) || !Array.isArray(state.data.items)) return [];
  return state.data.items.filter(isRecord);
}

function getQueryCount(query: Record<string, unknown> | undefined): number | null {
  if (!query) return null;
  const state = getQueryState(query);
  if (!state || state.status === "error") return null;
  const directCount = asNumber(state.data);
  if (directCount !== null) return directCount;
  if (isRecord(state.data)) return asNumber(state.data.count);
  return null;
}

function getCoverImage(data: Record<string, unknown> | null): string | undefined {
  if (!data) return undefined;
  const assetFormat = asString(data.asset_url_format);
  const filename =
    asString(data.header) ??
    asString(data.main_capsule) ??
    asString(data.small_capsule) ??
    asString(data.library_capsule);
  if (!assetFormat || !filename) return undefined;
  return `${STEAM_ASSET_BASE}${assetFormat.replace(/\$\{FILENAME\}/g, filename)}`;
}

function getReleaseText(data: Record<string, unknown> | null): string | undefined {
  if (!data) return undefined;
  const customReleaseDateMessage = asString(data.custom_release_date_message);
  const steamReleaseDate = asNumber(data.steam_release_date);
  if (customReleaseDateMessage && /\b\d{4}\b/.test(customReleaseDateMessage)) {
    return customReleaseDateMessage;
  }
  if (steamReleaseDate !== null && steamReleaseDate > 0) {
    return new Date(steamReleaseDate * 1000).toISOString().slice(0, 10);
  }
  return customReleaseDateMessage;
}

function divideDecimalBy256(value: string): [string, number] {
  const quotient: string[] = [];
  let remainder = 0;
  for (const char of value) {
    const current = remainder * 10 + Number(char);
    const digit = Math.floor(current / 256);
    if (digit > 0 || quotient.length > 0) quotient.push(String(digit));
    remainder = current % 256;
  }
  return [quotient.length > 0 ? quotient.join("") : "0", remainder];
}

function fixed64Bytes(steamId: string): Buffer {
  const bytes = Buffer.alloc(8);
  let digits = steamId.replace(/\D/g, "");
  if (!digits || digits === "0") return bytes;
  for (let i = 0; i < 8 && digits !== "0"; i++) {
    const [quotient, remainder] = divideDecimalBy256(digits);
    bytes[i] = remainder;
    digits = quotient;
  }
  return bytes;
}

export function encodeWishlistRequest(steamId: string): string {
  const body = Buffer.concat([Buffer.from([9]), fixed64Bytes(steamId)]);
  return body.toString("base64");
}

function readVarint(buf: Buffer, pos: number): [number, number] | null {
  let value = 0;
  let shift = 0;
  let p = pos;
  while (p < buf.length) {
    const byte = buf[p++];
    value += (byte & 0x7f) * Math.pow(2, shift);
    if ((byte & 0x80) === 0) {
      return Number.isSafeInteger(value) ? [value, p] : null;
    }
    shift += 7;
    if (shift > 49) return null;
  }
  return null;
}

function skipField(buf: Buffer, pos: number, wire: number): number | null {
  if (wire === 0) return readVarint(buf, pos)?.[1] ?? null;
  if (wire === 1) return pos + 8 <= buf.length ? pos + 8 : null;
  if (wire === 2) {
    const lengthInfo = readVarint(buf, pos);
    if (!lengthInfo) return null;
    const [length, next] = lengthInfo;
    if (length < 0 || next + length > buf.length) return null;
    return next + length;
  }
  if (wire === 5) return pos + 4 <= buf.length ? pos + 4 : null;
  return null;
}

export function parseFirstField1Varint(buf: Buffer): number | null {
  let pos = 0;
  while (pos < buf.length) {
    const tagInfo = readVarint(buf, pos);
    if (!tagInfo) return null;
    const tag = tagInfo[0];
    pos = tagInfo[1];
    const field = Math.floor(tag / 8);
    const wire = tag % 8;
    if (field === 1 && wire === 0) {
      return readVarint(buf, pos)?.[0] ?? null;
    }
    const next = skipField(buf, pos, wire);
    if (next === null) return null;
    pos = next;
  }
  return null;
}

function parseWishlistItem(buf: Buffer): ApiWishlistItem | null {
  let appid = 0;
  let pos = 0;
  while (pos < buf.length) {
    const tagInfo = readVarint(buf, pos);
    if (!tagInfo) return null;
    const tag = tagInfo[0];
    pos = tagInfo[1];
    const field = Math.floor(tag / 8);
    const wire = tag % 8;
    if (field === 1 && wire === 0) {
      const value = readVarint(buf, pos);
      if (!value) return null;
      appid = value[0];
      pos = value[1];
      continue;
    }
    const next = skipField(buf, pos, wire);
    if (next === null) return null;
    pos = next;
  }
  return isValidAppid(appid) ? { appid } : null;
}

export function parseGetWishlistResponse(buf: Buffer): ApiWishlistItem[] {
  const items: ApiWishlistItem[] = [];
  let pos = 0;
  while (pos < buf.length) {
    const tagInfo = readVarint(buf, pos);
    if (!tagInfo) return items;
    const tag = tagInfo[0];
    pos = tagInfo[1];
    const field = Math.floor(tag / 8);
    const wire = tag % 8;
    if (field === 1 && wire === 2) {
      const lengthInfo = readVarint(buf, pos);
      if (!lengthInfo) return items;
      const [length, start] = lengthInfo;
      if (length < 0 || start + length > buf.length) return items;
      const item = parseWishlistItem(buf.subarray(start, start + length));
      if (item) items.push(item);
      pos = start + length;
      continue;
    }
    const next = skipField(buf, pos, wire);
    if (next === null) return items;
    pos = next;
  }
  return items;
}

export function isPrivateApiResult(status: number, eresult: number | null): boolean {
  if (status === 401 || status === 402 || status === 403) return true;
  return eresult === 15;
}

export function parseJsonCountResponse(data: unknown): number | null {
  const response = isRecord(data) ? data.response : undefined;
  return isRecord(response) ? asNumber(response.count) : null;
}

export function parseJsonWishlistResponse(data: unknown): ApiWishlistItem[] {
  const response = isRecord(data) ? data.response : undefined;
  if (!isRecord(response) || !Array.isArray(response.items)) return [];
  return response.items
    .filter(isRecord)
    .map((item) => asNumber(item.appid))
    .filter((appid): appid is number => appid !== null && Number.isInteger(appid) && appid > 0)
    .map((appid) => ({ appid }));
}

export function parseWishlistPageResult(html: string, steamId: string): WishlistPageResult {
  const queries = parseQueries(html);
  if (queries.length === 0) {
    return { items: [], private: true };
  }

  const queryIndex = buildWishlistPageQueryIndex(queries, steamId);
  const totalKnown = getQueryCount(queryIndex.countQuery);
  const rawItems = getWishlistItems(queryIndex.wishlistQuery);

  if (rawItems.length === 0) {
    const privateFlag = (totalKnown ?? 0) > 0;
    return {
      items: [],
      private: privateFlag,
      totalKnown: totalKnown ?? undefined,
    };
  }

  const items = new Map<number, WishlistItem>();
  for (const rawItem of rawItems) {
    const appid = asNumber(rawItem.appid);
    if (appid === null || !Number.isInteger(appid)) continue;

    const defaultData = getQueryData(queryIndex.storeItemQueries.get(storeItemCacheKey(appid, "default_info")));
    const assetsData = getQueryData(queryIndex.storeItemQueries.get(storeItemCacheKey(appid, "include_assets")));
    const releaseData = getQueryData(queryIndex.storeItemQueries.get(storeItemCacheKey(appid, "include_release")));

    const title =
      asString(defaultData?.name) ??
      asString(defaultData?.store_url_slug)?.replace(/_/g, " ") ??
      `App ${appid}`;

    items.set(appid, {
      appid,
      title,
      releaseDateText: getReleaseText(releaseData),
      coverImage: getCoverImage(assetsData),
    });
  }

  const parsedItems = Array.from(items.values());
  return {
    items: parsedItems,
    private: false,
    totalKnown: totalKnown ?? undefined,
  };
}

export function parseWishlistDate(text?: string): {
  date: string | null;
  comingSoon: boolean;
} {
  if (!text) return { date: null, comingSoon: true };
  const cleaned = text.replace(/\u21b5/g, "").replace(/\s+/g, " ").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleaned)) {
    return { date: null, comingSoon: true };
  }

  const parsed = new Date(`${cleaned}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) {
    return { date: null, comingSoon: true };
  }

  return { date: parsed.toISOString().slice(0, 10), comingSoon: false };
}
