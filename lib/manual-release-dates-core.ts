import {
  epochFromWallClock,
  localDateFromTs,
  localTimeFromTs,
  STORE_UTC_ZONE,
  type TzSpec,
} from "./release-time-core.ts";
import { steamAppUrl } from "./steam-app.ts";
import type { UpcomingGame } from "./types.ts";

export const MANUAL_RELEASE_DATES_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS manual_release_dates (
  steam_id TEXT NOT NULL REFERENCES users(steam_id) ON DELETE CASCADE,
  appid INTEGER NOT NULL,
  release_date TEXT NOT NULL,
  release_time TEXT,
  name TEXT NOT NULL,
  header_image TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (steam_id, appid)
);
CREATE INDEX IF NOT EXISTS manual_release_dates_steam_id_idx ON manual_release_dates (steam_id, release_date);
`;

export const MANUAL_RELEASE_DATES_LIST_SQL = `
SELECT appid, release_date, release_time, name, header_image, created_at
FROM manual_release_dates
WHERE steam_id = ?
ORDER BY release_date DESC, appid
`;

export const MANUAL_RELEASE_DATES_UPSERT_SQL = `
INSERT INTO manual_release_dates (steam_id, appid, release_date, release_time, name, header_image, created_at)
VALUES (?, ?, ?, ?, ?, ?, ?)
ON CONFLICT (steam_id, appid) DO UPDATE SET
  release_date = excluded.release_date,
  release_time = excluded.release_time,
  name = excluded.name,
  header_image = COALESCE(excluded.header_image, manual_release_dates.header_image),
  created_at = excluded.created_at
`;

export const MANUAL_RELEASE_DATES_DELETE_ONE_SQL = `
DELETE FROM manual_release_dates
WHERE steam_id = ? AND appid = ?
`;

export const MANUAL_RELEASE_DATES_GET_ONE_SQL = `
SELECT release_time
FROM manual_release_dates
WHERE steam_id = ? AND appid = ?
`;



/**
 * A manual date is replaced once the real release moment has passed (Steam
 * reports the game out of Early Access with a past release timestamp). While
 * the real release is still in the future — or while the game is in Early
 * Access — the user's date wins.
 *
 * The reconciled date is the PT calendar day (STORE_UTC_ZONE) — the canonical
 * Steam release day. Reconciled records keep `dateSource: "manual"` and
 * therefore skip `shiftReleaseDatesToLocal`, so for releases landing in the
 * 00:00–07:00 UTC window users east of PT see the PT day instead of their
 * local day (accepted convention, N-18).
 */
export function realReleaseDateFor(
  item: { earlyAccess: boolean | null; releaseTs?: number; fullReleaseTs?: number } | undefined,
  nowTs: number = Date.now() / 1000
): string | undefined {
  if (!item || item.earlyAccess !== false) return undefined;
  const ts = item.fullReleaseTs ?? item.releaseTs;
  if (typeof ts !== "number" || !Number.isFinite(ts) || ts <= 0 || ts > nowTs) return undefined;
  return localDateFromTs(ts, { kind: "iana", zone: STORE_UTC_ZONE });
}

export interface ManualReleaseDateEntry {
  appid: number;
  releaseDate: string;
  /** User-set wall-clock release time ("HH:MM"), interpreted in the release time zone. */
  releaseTime?: string;
  name: string;
  headerImage?: string;
  createdAt: number;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const HH_MM = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isValidReleaseDate(value: unknown): value is string {
  if (typeof value !== "string" || !ISO_DATE.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function isValidReleaseTime(value: unknown): value is string {
  return typeof value === "string" && HH_MM.test(value);
}

/** Games the user placed on the calendar by hand with a manual release date. */
function manualEntryToUpcoming(entry: ManualReleaseDateEntry, tz: TzSpec | null): UpcomingGame {
  return {
    appid: entry.appid,
    name: entry.name,
    headerImage: entry.headerImage,
    sources: ["library"],
    releaseDate: entry.releaseDate,
    releaseTime: entry.releaseTime,
    dateSource: "manual",
    steamUrl: steamAppUrl(entry.appid),
    steamType: "game",
    releaseTs: customReleaseTs(entry, tz),
  };
}

/** A stored wall-clock time wins over any Steam-derived timestamp. */
function customReleaseTs(entry: ManualReleaseDateEntry, tz: TzSpec | null): number | undefined {
  if (!entry.releaseTime) return undefined;
  return epochFromWallClock(entry.releaseDate, entry.releaseTime, tz);
}

/** Whole-day shift between two ISO dates (UTC arithmetic, DST-safe). */
export function dayShiftBetween(
  fromDate: string | null | undefined,
  toDate: string
): number | undefined {
  if (!fromDate) return undefined;
  const from = Date.parse(`${fromDate}T00:00:00Z`);
  const to = Date.parse(`${toDate}T00:00:00Z`);
  if (!Number.isFinite(from) || !Number.isFinite(to)) return undefined;
  return Math.round((to - from) / 86_400_000);
}

/**
 * Keeps the wall-clock release time when a date is overridden: the time of
 * day is re-resolved against the manual date in the same zone, so 08:00 stays
 * 08:00 across DST edges. Games without a precise timestamp (wishlist text
 * dates, EA panel entries) keep no time.
 */
function shiftedReleaseTs(
  game: { releaseDate?: string | null; releaseTs?: number },
  manualDate: string,
  tz: TzSpec = null
): number | undefined {
  const ts = game.releaseTs;
  if (typeof ts !== "number" || !Number.isFinite(ts)) return undefined;
  const shift = dayShiftBetween(game.releaseDate, manualDate);
  if (shift === undefined) return ts;
  const wallTime = localTimeFromTs(ts, tz);
  return epochFromWallClock(manualDate, wallTime, tz) ?? ts + shift * 86_400;
}

/**
 * Adds manual release dates on top of the collected calendar: existing appids
 * get the manual date with the release time kept at the same wall clock, or
 * with the user's wall-clock time when one is set; new appids are added.
 */
export function mergeManualReleaseDates(
  games: readonly UpcomingGame[],
  entries: readonly ManualReleaseDateEntry[],
  tz: TzSpec | null = null
): UpcomingGame[] {
  if (entries.length === 0) return [...games];
  const byAppid = new Map(entries.map((entry) => [entry.appid, entry]));
  const merged = games.map((game) => {
    const entry = byAppid.get(game.appid);
    if (!entry) return game;
    byAppid.delete(game.appid);
    return {
      ...game,
      releaseDate: entry.releaseDate,
      releaseTime: entry.releaseTime,
      dateSource: "manual" as const,
      releaseTs: customReleaseTs(entry, tz) ?? shiftedReleaseTs(game, entry.releaseDate, tz),
      releaseYear: Number(entry.releaseDate.slice(0, 4)),
    };
  });
  for (const entry of byAppid.values()) merged.push(manualEntryToUpcoming(entry, tz));
  return merged;
}
