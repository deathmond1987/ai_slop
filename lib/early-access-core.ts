import { steamAppUrl } from "./steam-app.ts";
import { normalizeSteamStoreCc } from "./store-cc.ts";
import type { SteamPriceOverview, UpcomingGame } from "./types";

export const EARLY_ACCESS_DEFAULT_STORE_CC = "us";
export const EARLY_ACCESS_DEFAULT_TIMEOUT_MS = 15000;
export const EARLY_ACCESS_MAX_TIMEOUT_MS = 60000;
export const EARLY_ACCESS_NEGATIVE_TTL_MS = 60 * 1000;
export const EARLY_ACCESS_OWNED_CACHE_PREFIX = "earlyaccess:owned:details:v4:";

export function earlyAccessOwnedCachePrefix(steamId: string): string {
  return `${EARLY_ACCESS_OWNED_CACHE_PREFIX}getitems2:${steamId}`;
}

export const EARLY_ACCESS_BLACKLIST_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS early_access_blacklist (
  steam_id TEXT NOT NULL REFERENCES users(steam_id) ON DELETE CASCADE,
  appid INTEGER NOT NULL,
  name TEXT NOT NULL,
  header_image TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (steam_id, appid)
);
`;

export const EARLY_ACCESS_BLACKLIST_UPSERT_SQL = `
INSERT INTO early_access_blacklist (steam_id, appid, name, header_image, created_at)
VALUES (?, ?, ?, ?, ?)
ON CONFLICT (steam_id, appid) DO UPDATE SET
  name = excluded.name,
  header_image = COALESCE(excluded.header_image, early_access_blacklist.header_image)
`;

export const EARLY_ACCESS_BLACKLIST_LIST_SQL = `
SELECT appid, name, header_image, created_at
FROM early_access_blacklist
WHERE steam_id = ?
ORDER BY created_at DESC, appid
`;

/** Bulk delete: placeholders are filled with one "?" per appid. */
export function earlyAccessBlacklistDeleteManySql(count: number): string {
  return `DELETE FROM early_access_blacklist WHERE steam_id = ? AND appid IN (${Array.from(
    { length: Math.max(1, count) },
    () => "?"
  ).join(",")})`;
}

export interface EarlyAccessBlacklistEntry {
  appid: number;
  name: string;
  headerImage?: string;
  createdAt: number;
}

/** Hides blacklisted games from an Early Access result without touching cached data. */
export function applyEarlyAccessBlacklist<T extends { games: EarlyAccessGame[] }>(
  result: T,
  blacklisted: ReadonlySet<number>
): T {
  if (blacklisted.size === 0 || result.games.length === 0) return result;
  return { ...result, games: result.games.filter((game) => !blacklisted.has(game.appid)) };
}

export interface EarlyAccessGame {
  appid: number;
  name: string;
  steamUrl: string;
  playtimeForever?: number;
  headerImage?: string;
  steamType?: string;
  isFree?: boolean;
  releaseDate?: string;
  releaseYear?: number;
  price?: SteamPriceOverview;
  steamGenres?: string[];
}

export interface EarlyAccessSessionResult {
  ready: boolean;
  reason?: "signed_out" | "no_api_key" | "steam_api" | "in_progress" | "error";
  storeCc: string;
  games: EarlyAccessGame[];
  indexedCount: number;
  checkedAt: number;
  partial: boolean;
}

function readPositiveInt(raw: string | undefined, fallback: number, max?: number): number {
  if (raw === undefined) return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  const value = Math.floor(parsed);
  return max ? Math.min(value, max) : value;
}

export function earlyAccessStoreCc(value?: string | null): string {
  return (
    normalizeSteamStoreCc(value) ??
    normalizeSteamStoreCc(process.env.EARLY_ACCESS_STORE_CC) ??
    EARLY_ACCESS_DEFAULT_STORE_CC
  );
}

export function earlyAccessTimeoutMs(): number {
  return readPositiveInt(process.env.EARLY_ACCESS_TIMEOUT_MS, EARLY_ACCESS_DEFAULT_TIMEOUT_MS, EARLY_ACCESS_MAX_TIMEOUT_MS);
}

export function normalizeEarlyAccessGame(
  value: { appid: number; name?: string | null; playtime_forever?: number | null }
): EarlyAccessGame {
  return {
    appid: value.appid,
    name: value.name?.trim() || `Steam App ${value.appid}`,
    steamUrl: steamAppUrl(value.appid),
    playtimeForever: Number.isFinite(value.playtime_forever) ? Math.max(0, Math.floor(value.playtime_forever as number)) : 0,
  };
}

export function earlyAccessGameToUpcoming(game: EarlyAccessGame): UpcomingGame {
  return {
    appid: game.appid,
    name: game.name,
    headerImage: game.headerImage,
    sources: ["library"],
    releaseDate: game.releaseDate ?? null,
    releaseYear: game.releaseYear,
    dateSource: game.releaseDate
      ? "steam"
      : typeof game.releaseYear === "number"
        ? "steamYear"
        : "unknown",
    steamUrl: game.steamUrl,
    steamType: game.steamType,
    isFree: game.isFree,
    playtimeForever: game.playtimeForever,
    genres: game.steamGenres,
    isEarlyAccess: true,
  };
}

export interface EarlyAccessDetailsLike {
  genres?: { description?: string }[] | null;
}

/** Adds Steam store genres to an Early Access game; returns the same object when there are none. */
export function applyEarlyAccessDetails(
  game: EarlyAccessGame,
  details: EarlyAccessDetailsLike | null | undefined
): EarlyAccessGame {
  const genres = details?.genres
    ?.map((genre) => genre.description)
    .filter((genre): genre is string => Boolean(genre));
  if (!genres?.length) return game;
  return { ...game, steamGenres: genres.slice(0, 6) };
}