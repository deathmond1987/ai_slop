import { createHash } from "node:crypto";
import type { CacheGet, CacheSet } from "./cached-dedupe";
import { normalizeSteamStoreCc } from "./store-cc.ts";
import type { IdentifiedSession } from "./types";

export const UPCOMING_CACHE_PREFIX = "upcoming:v8:";
export const UPCOMING_CACHE_TTL_MS = 300_000;
export const UPCOMING_STALE_HARD_TTL_MS = 26 * 60 * 60 * 1000;

const UPCOMING_CACHE_ENVELOPE_VERSION = 1;

export interface UpcomingCacheEnvelope<T> {
  v: number;
  fetchedAt: number;
  softExpiresAt: number;
  value: T;
}

export interface UpcomingCacheRead<T> {
  value: T;
  state: "fresh" | "stale";
}

export function wrapUpcomingCacheEntry<T>(
  value: T,
  softTtlMs: number,
  fetchedAt = Date.now()
): UpcomingCacheEnvelope<T> {
  return {
    v: UPCOMING_CACHE_ENVELOPE_VERSION,
    fetchedAt,
    softExpiresAt: fetchedAt + softTtlMs,
    value,
  };
}

export function unwrapUpcomingCacheEntry<T>(
  raw: unknown
): UpcomingCacheEnvelope<T> | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const candidate = raw as Partial<UpcomingCacheEnvelope<T>>;
  if (candidate.v !== UPCOMING_CACHE_ENVELOPE_VERSION) return undefined;
  if (typeof candidate.fetchedAt !== "number") return undefined;
  if (typeof candidate.softExpiresAt !== "number") return undefined;
  return raw as UpcomingCacheEnvelope<T>;
}

export async function readUpcomingCache<T>(
  cacheGet: CacheGet,
  key: string,
  now = Date.now()
): Promise<UpcomingCacheRead<T> | undefined> {
  const envelope = unwrapUpcomingCacheEntry<T>(await cacheGet<unknown>(key));
  if (!envelope) return undefined;
  return {
    value: envelope.value,
    state: envelope.softExpiresAt > now ? "fresh" : "stale",
  };
}

function parsePositiveInt(value: string | undefined): number | undefined {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return undefined;
  return Math.round(parsed);
}

export function upcomingCacheTtlMs(): number {
  const seconds = parsePositiveInt(process.env.UPCOMING_CACHE_TTL_SECONDS);
  if (seconds !== undefined) return seconds * 1000;
  const milliseconds = parsePositiveInt(process.env.UPCOMING_CACHE_TTL_MS);
  if (milliseconds !== undefined) return milliseconds;
  return UPCOMING_CACHE_TTL_MS;
}

export interface UpcomingCacheContext {
  steamId: string;
  apiKey?: string | null;
  storeCc?: string | null;
  today: string;
}

export interface LoadUpcomingWithCacheOptions<T> {
  context: UpcomingCacheContext;
  cacheGet: CacheGet;
  cacheSet: CacheSet;
  factory: (
    cacheKey: string,
    apiKeyHash: string,
    storeCcHash?: string
  ) => Promise<T>;
  pending?: Map<string, Promise<T>>;
  ttlMs?: number | ((value: T) => number);
  onRefreshError?: (error: unknown) => void;
  force?: boolean;
}

export function shortHash(value?: string | null): string {
  if (!value) return "none";
  return createHash("sha256").update(value).digest("hex").slice(0, 16);
}

export function upcomingStoreCcHash(storeCc?: string | null): string | undefined {
  const normalizedStoreCc = normalizeSteamStoreCc(storeCc);
  return normalizedStoreCc ? shortHash(normalizedStoreCc) : undefined;
}

export function upcomingCacheKeyFromHashes(
  steamId: string,
  apiKeyHash: string,
  today: string,
  storeCcHash?: string
): string {
  const base = `${UPCOMING_CACHE_PREFIX}${steamId}:${apiKeyHash}:${today}`;
  return storeCcHash ? `${base}:${storeCcHash}` : base;
}

export function upcomingCacheKeyFromContext(context: UpcomingCacheContext): string {
  return upcomingCacheKeyFromHashes(
    context.steamId,
    shortHash(context.apiKey),
    context.today,
    upcomingStoreCcHash(context.storeCc)
  );
}

export function upcomingCacheKey(
  session: Pick<IdentifiedSession, "steamId" | "apiKey" | "storeCc">,
  today: string
): string {
  return upcomingCacheKeyFromHashes(
    session.steamId,
    shortHash(session.apiKey),
    today,
    upcomingStoreCcHash(session.storeCc)
  );
}

export async function loadUpcomingWithCache<T>({
  context,
  cacheGet,
  cacheSet,
  factory,
  pending,
  ttlMs,
  onRefreshError,
  force = false,
}: LoadUpcomingWithCacheOptions<T>): Promise<T> {
  const apiKeyHash = shortHash(context.apiKey);
  const storeCcHash = upcomingStoreCcHash(context.storeCc);
  const cacheKey = upcomingCacheKeyFromHashes(
    context.steamId,
    apiKeyHash,
    context.today,
    storeCcHash
  );

  const cached = await readUpcomingCache<T>(cacheGet, cacheKey);
  if (cached?.state === "fresh" && !force) return cached.value;

  const resolveTtl = (value: T): number => {
    if (typeof ttlMs === "function") return ttlMs(value);
    return ttlMs ?? upcomingCacheTtlMs();
  };

  const run = async (): Promise<T> => {
    const value = await factory(cacheKey, apiKeyHash, storeCcHash);
    await cacheSet(
      cacheKey,
      wrapUpcomingCacheEntry(value, resolveTtl(value)),
      UPCOMING_STALE_HARD_TTL_MS
    );
    return value;
  };

  if (!pending) {
    if (!cached || force) return run();
    void run().catch((error) => {
      onRefreshError?.(error);
    });
    return cached.value;
  }

  const inflight = pending.get(cacheKey);
  if (inflight) {
    if (cached && !force) return cached.value;
    return inflight;
  }

  if (cached && !force) {
    const refresh = run();
    pending.set(cacheKey, refresh);
    void refresh
      .catch((error) => {
        onRefreshError?.(error);
      })
      .finally(() => {
        pending.delete(cacheKey);
      });
    return cached.value;
  }

  const promise = run().finally(() => {
    pending.delete(cacheKey);
  });
  pending.set(cacheKey, promise);
  return promise;
}
