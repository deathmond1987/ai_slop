import type { SteamPriceOverview, UpcomingGame } from "./types";
import { isValidAppid, parseAppid, steamAppUrl } from "./steam-app.ts";
import { normalizeSteamStoreCc } from "./store-cc.ts";
import { wishlistResultStatus, type WishlistResultStatus } from "./wishlist-core.ts";
import {
  applyKnownWishlistDate,
  applySteamDateInfo,
  hasKnownSteamDate,
  hasKnownReleasedSteamDate,
  isPlaceholderYearEndDate,
  parseSteamDateInfo,
  shouldRemoveKnownReleasedSteamGame,
  shouldRemovePastYearOnlySteamGame,
  shouldRemoveUnknownLibraryOnly,
  type ReleaseDateGame,
} from "./release-dates.ts";

const REMOVED_STEAM_TYPES = new Set([
  "microtransaction",
  "config",
  "video",
  "hardware",
  "music",
  "series",
]);

const SMALL_LIBRARY_LIMIT = 150;
export const SMALL_LIBRARY_BASE_SCORE = 1000;
export const MAX_DETAIL_CANDIDATES = 250;
const OWNED_RECENT_WINDOW_MS = 365 * 24 * 60 * 60 * 1000;
const HIGH_APPID_UNRELEASED_THRESHOLD = 2_000_000;

export interface AppDetailsLike {
  name?: string;
  type?: string;
  is_free?: boolean;
  developer?: string[];
  publisher?: string[];
  header_image?: string;
  genres?: { id?: string; type?: string; description: string }[];
  release_date?: { date: string; coming_soon: boolean };
  fullgame?: { appid: string | number; name?: string };
  price_overview?: SteamPriceOverview;
}

export interface OwnedGameLike {
  appid: number;
  name: string;
  playtime_forever: number;
  time_created?: number;
  has_community_visible_stats?: boolean;
}

export interface ScratchGame extends UpcomingGame {
  wishlistDateText?: string;
  steamType?: string;
}

export interface WishlistItemLike {
  appid: number;
  title: string;
  releaseDateText?: string;
  coverImage?: string;
}

export interface WishlistDetailsEntryLike {
  appid: number;
  details: AppDetailsLike | null;
}

export interface WishlistResultLike {
  items: WishlistItemLike[];
  private: boolean;
  totalKnown?: number;
  details?: WishlistDetailsEntryLike[];
  status?: WishlistResultStatus;
}

export interface OwnedCandidate {
  appid: number;
  owned: OwnedGameLike;
  score: number;
}

export interface CandidateBuildResult {
  map: Map<number, ScratchGame>;
  candidateScores: Map<number, number>;
  prefetchedAppDetails: Map<number, AppDetailsLike | null>;
  warnings: string[];
  libraryAvailable: boolean;
  wishlistPrivate: boolean;
  wishlistPartial: boolean;
  wishlistShown: number;
  wishlistTotalKnown?: number;
  wishlistStatus?: WishlistResultStatus;
}

function setScore(candidateScores: Map<number, number>, appid: number, score: number): void {
  candidateScores.set(appid, Math.max(candidateScores.get(appid) ?? 0, score));
}

function isFallbackTitle(name: string | undefined, appid: number): boolean {
  if (!name) return true;
  const trimmed = name.trim();
  if (!trimmed) return true;
  if (trimmed === `App ${appid}` || trimmed === `Steam App ${appid}`) return true;
  return /^(?:Steam\s+App|App)\s+\d+/i.test(trimmed);
}

export function needsAppDetails(game: ScratchGame, today: string): boolean {
  if (isFallbackTitle(game.name, game.appid)) return true;
  if (!game.headerImage) return true;
  if (hasKnownReleasedSteamDate(game, today)) return false;
  if (isPlaceholderYearEndDate(game.wishlistDateText)) return true;
  return !hasKnownSteamDate(game);
}

export function applyAppDetails(
  map: Map<number, ScratchGame>,
  appid: number,
  details: AppDetailsLike | null,
  storeCc?: string | null
): void {
  const game = map.get(appid);
  if (!game) return;

  const type = details?.type?.toLowerCase();
  if (type) game.steamType = type;

  if (type && REMOVED_STEAM_TYPES.has(type)) {
    map.delete(appid);
    return;
  }

  if (details && Object.prototype.hasOwnProperty.call(details, "is_free")) {
    game.isFree = details.is_free === true;
  }

  const fullgameAppid = parseAppid(details?.fullgame?.appid);
  if (fullgameAppid !== undefined) {
    game.fullgame = {
      appid: fullgameAppid,
      name: details?.fullgame?.name,
    };
  }

  if (details?.name) game.name = details.name;
  if (details?.header_image) game.headerImage = details.header_image;
  if (details?.genres?.length) {
    game.genres = details.genres.map((x) => x.description).filter(Boolean).slice(0, 6);
  }
  if (details?.developer?.length) game.developer = details.developer.join(", ");
  if (details?.publisher?.length) game.publisher = details.publisher.join(", ");

  if (details?.release_date?.date) {
    const knownPlaceholder = !game.releaseDate && isPlaceholderYearEndDate(game.wishlistDateText);
    if (!hasKnownSteamDate(game) || knownPlaceholder) {
      applySteamDateInfo(
        game,
        parseSteamDateInfo(details.release_date.date),
        { demotePlaceholder: details.release_date.coming_soon }
      );
    }
  }

  if (details?.price_overview) {
    game.price = details.price_overview;
    game.priceCc = normalizeSteamStoreCc(storeCc) ?? game.priceCc;
  }
}

/**
 * Enrichment for manual calendar entries (Early Access panel) that have no
 * collected counterpart. Applies Steam store metadata only: the manual release
 * date, year, timestamp and date source are never touched, and the game is
 * kept even when Steam reports a removed type.
 */
export function applyManualGameDetails(
  game: UpcomingGame,
  details: AppDetailsLike | null,
  storeCc?: string | null
): UpcomingGame {
  if (!details) return game;
  const next: UpcomingGame = { ...game };

  const type = details.type?.toLowerCase();
  if (type) next.steamType = type;

  if (details.name) next.name = details.name;
  if (details.header_image) next.headerImage = details.header_image;
  if (details.genres?.length) {
    next.genres = details.genres.map((x) => x.description).filter(Boolean).slice(0, 6);
  }
  if (details.developer?.length) next.developer = details.developer.join(", ");
  if (details.publisher?.length) next.publisher = details.publisher.join(", ");
  if (Object.prototype.hasOwnProperty.call(details, "is_free")) {
    next.isFree = details.is_free === true;
  }
  const fullgameAppid = parseAppid(details.fullgame?.appid);
  if (fullgameAppid !== undefined) {
    next.fullgame = { appid: fullgameAppid, name: details.fullgame?.name };
  }
  if (details.price_overview) {
    next.price = details.price_overview;
    next.priceCc = normalizeSteamStoreCc(storeCc) ?? next.priceCc;
  }

  return next;
}

export function emptyCandidateResult(): CandidateBuildResult {
  return {
    map: new Map<number, ScratchGame>(),
    candidateScores: new Map<number, number>(),
    prefetchedAppDetails: new Map<number, AppDetailsLike | null>(),
    warnings: [],
    libraryAvailable: false,
    wishlistPrivate: false,
    wishlistPartial: false,
    wishlistShown: 0,
    wishlistTotalKnown: undefined,
    wishlistStatus: undefined,
  };
}

export function initializeCandidatesFromWishlist(
  wishlist: WishlistResultLike,
  storeCc?: string | null
): CandidateBuildResult {
  const result = emptyCandidateResult();
  const normalizedStoreCc = normalizeSteamStoreCc(storeCc);
  const status = wishlistResultStatus(wishlist);
  const isPrivate = wishlist.private || status === "private";
  result.wishlistPrivate = isPrivate;
  result.wishlistStatus = status;
  result.wishlistShown = wishlist.items.length;
  result.wishlistTotalKnown = isPrivate ? undefined : wishlist.totalKnown;

  if (isPrivate) {
    result.warnings.push("wishlistHidden");
  } else if (status === "unknown") {
    result.wishlistPartial = true;
    result.warnings.push("wishlistFailed");
  } else if ((wishlist.totalKnown ?? 0) > wishlist.items.length) {
    result.wishlistPartial = true;
    result.warnings.push("wishlistPartial");
  }

  for (const item of wishlist.items) {
    const appid = parseAppid(item.appid);
    if (appid === undefined) continue;
    const existing = result.map.get(appid);
    if (existing) {
      if (!existing.sources.includes("wishlist")) existing.sources.push("wishlist");
      if (!existing.headerImage) existing.headerImage = item.coverImage;
      if (!existing.wishlistDateText) existing.wishlistDateText = item.releaseDateText;
      applyKnownWishlistDate(existing, item.releaseDateText);
    } else {
      const game: ScratchGame = {
        appid,
        name: item.title || `App ${appid}`,
        headerImage: item.coverImage,
        sources: ["wishlist"],
        releaseDate: null,
        dateSource: "unknown",
        steamUrl: steamAppUrl(appid),
        wishlistDateText: item.releaseDateText,
      };
      applyKnownWishlistDate(game, item.releaseDateText);
      result.map.set(appid, game);
    }
    setScore(result.candidateScores, appid, 10000);
  }

  for (const entry of wishlist.details ?? []) {
    const appid = parseAppid(entry.appid);
    if (appid === undefined) continue;
    if (!entry.details) continue;
    result.prefetchedAppDetails.set(appid, entry.details);
    applyAppDetails(result.map, appid, entry.details, normalizedStoreCc);
  }

  return result;
}

export function addOwnedCandidates(
  result: CandidateBuildResult,
  owned: OwnedGameLike[],
  nowMs: number
): boolean {
  result.libraryAvailable = true;
  const isSmallLibrary = owned.length <= SMALL_LIBRARY_LIMIT;
  const ownedCandidates: OwnedCandidate[] = [];

  for (const g of owned) {
    const appid = parseAppid(g.appid);
    if (appid === undefined) continue;
    const libraryName = g.name || `Steam App ${appid}`;
    const existing = result.map.get(appid);
    if (existing) {
      if (!existing.sources.includes("library")) existing.sources.push("library");
      if (
        !existing.name ||
        existing.name === `App ${appid}` ||
        existing.name === `Steam App ${appid}`
      ) {
        existing.name = libraryName;
      }
      existing.playtimeForever = g.playtime_forever;
      setScore(result.candidateScores, appid, 10000);
      continue;
    }

    const score = scoreOwnedCandidate(g, nowMs);
    if (isSmallLibrary) {
      ownedCandidates.push({
        appid,
        owned: g,
        score: Math.max(score, SMALL_LIBRARY_BASE_SCORE),
      });
    } else if (score > 0) {
      ownedCandidates.push({ appid, owned: g, score });
    }
  }

  if (!ownedCandidates.length) return true;

  const remaining = Math.max(0, MAX_DETAIL_CANDIDATES - result.candidateScores.size);
  const allOwnedCandidatesAdded = ownedCandidates.length <= remaining;

  if (remaining > 0) {
    ownedCandidates.sort((a, b) => b.score - a.score || b.appid - a.appid);
    for (const candidate of ownedCandidates.slice(0, remaining)) {
      const g = candidate.owned;
      const libraryName = g.name || `Steam App ${g.appid}`;
      result.map.set(candidate.appid, {
        appid: candidate.appid,
        name: libraryName,
        sources: ["library"],
        releaseDate: null,
        dateSource: "unknown",
        steamUrl: steamAppUrl(candidate.appid),
        playtimeForever: g.playtime_forever,
      });
      setScore(result.candidateScores, candidate.appid, candidate.score);
    }
  }

  return allOwnedCandidatesAdded;
}

export function scoreOwnedCandidate(g: OwnedGameLike, nowMs: number): number {
  let score = 0;
  const recentOwned =
    typeof g.time_created === "number" && g.time_created * 1000 > nowMs - OWNED_RECENT_WINDOW_MS;

  if (g.playtime_forever === 0) {
    if (recentOwned) {
      score += g.appid >= HIGH_APPID_UNRELEASED_THRESHOLD ? 11000 : 10000;
    } else if (g.appid >= HIGH_APPID_UNRELEASED_THRESHOLD) {
      score += 8000;
    }
  }

  return score;
}

export function selectDetailCandidates(
  result: CandidateBuildResult,
  today: string,
  storeCc?: string | null
): number[] {
  const normalizedStoreCc = normalizeSteamStoreCc(storeCc);
  const detailCandidates: Array<[number, number]> = [];
  for (const [appid, score] of result.candidateScores) {
    const game = result.map.get(appid);
    if (!game) continue;
    if (!isValidAppid(appid)) continue;

    const hasPrefetched = result.prefetchedAppDetails.has(appid);
    const prefetchedDetails = result.prefetchedAppDetails.get(appid);
    const hasRegionalPrefetchedPrice = Boolean(
      normalizedStoreCc && prefetchedDetails?.price_overview
    );

    if (hasPrefetched && (!normalizedStoreCc || hasRegionalPrefetchedPrice)) continue;
    if (hasKnownReleasedSteamDate(game, today) && !hasRegionalPrefetchedPrice) continue;
    if (!needsAppDetails(game, today) && !normalizedStoreCc) continue;
    detailCandidates.push([appid, score]);
  }

  return detailCandidates
    .sort((a, b) => b[1] - a[1] || b[0] - a[0])
    .slice(0, MAX_DETAIL_CANDIDATES)
    .map(([appid]) => appid);
}

export function applyReleaseFilters(map: Map<number, ScratchGame>, today: string): void {
  const currentYear = Number(today.slice(0, 4));
  for (const [appid, game] of map) {
    if (shouldRemoveKnownReleasedSteamGame(game, today)) {
      map.delete(appid);
      continue;
    }
    if (shouldRemovePastYearOnlySteamGame(game, currentYear)) {
      map.delete(appid);
    }
  }
}

export function removeUnknownLibraryOnly(map: Map<number, ScratchGame>): void {
  for (const [appid, game] of map) {
    if (shouldRemoveUnknownLibraryOnly(game)) {
      map.delete(appid);
    }
  }
}

export function buildUpcomingList(map: Map<number, ScratchGame>): UpcomingGame[] {
  const list: UpcomingGame[] = Array.from(map.values()).map((g) => ({
    appid: g.appid,
    name: g.name || `Steam App ${g.appid}`,
    headerImage: g.headerImage,
    sources: g.sources,
    releaseDate: g.releaseDate,
    releaseYear: g.releaseYear,
    dateSource: g.dateSource,
    releaseTs: g.releaseTs,
    steamUrl: g.steamUrl,
    steamType: g.steamType,
    isFree: g.isFree,
    fullgame: g.fullgame,
    genres: g.genres,
    playtimeForever: g.playtimeForever,
    developer: g.developer,
    publisher: g.publisher,
    price: g.price,
    priceCc: g.priceCc,
  }));

  list.sort((a, b) => {
    const aName = a.name || `Steam App ${a.appid}`;
    const bName = b.name || `Steam App ${b.appid}`;
    if (a.releaseDate && b.releaseDate) {
      if (a.releaseDate === b.releaseDate) return aName.localeCompare(bName);
      return a.releaseDate.localeCompare(b.releaseDate);
    }
    if (!a.releaseDate && !b.releaseDate) {
      const aYear = a.releaseYear ?? Number.MAX_SAFE_INTEGER;
      const bYear = b.releaseYear ?? Number.MAX_SAFE_INTEGER;
      if (aYear !== bYear) return aYear - bYear;
      return aName.localeCompare(bName);
    }
    if (!a.releaseDate) return 1;
    return -1;
  });

  return list;
}

export function toUpcomingResult(result: CandidateBuildResult, games: UpcomingGame[]) {
  return {
    games,
    warnings: result.warnings,
    libraryAvailable: result.libraryAvailable,
    wishlistPrivate: result.wishlistPrivate,
    wishlistPartial: result.wishlistPartial,
    wishlistShown: result.wishlistShown,
    wishlistTotalKnown: result.wishlistTotalKnown,
    wishlistStatus: result.wishlistStatus,
  };
}

export type { ReleaseDateGame };
