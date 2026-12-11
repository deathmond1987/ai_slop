import type { Lang, UpcomingGame } from "./types";

export interface TzOffsetSpec {
  kind: "offset";
  minutes: number;
}

export interface TzIanaSpec {
  kind: "iana";
  zone: string;
}

export type TzSpec = TzOffsetSpec | TzIanaSpec | null;

export const STORE_UTC_ZONE = "America/Los_Angeles";
export const UTC_OFFSET_MIN_MINUTES = -720;
export const UTC_OFFSET_MAX_MINUTES = 840;
/** Cookie with the browser IANA time zone, synced by TimezoneSync. */
export const UI_TZ_COOKIE = "ui_tz";

export interface ZonedDateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

function zoneNameFor(tz: TzSpec): string {
  if (tz?.kind === "iana") return tz.zone;
  return STORE_UTC_ZONE;
}

const PARTS_CACHE = new Map<string, Intl.DateTimeFormat>();

function partsFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = PARTS_CACHE.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    PARTS_CACHE.set(timeZone, formatter);
  }
  return formatter;
}

function partsFromFormatter(
  formatter: Intl.DateTimeFormat,
  date: Date
): ZonedDateParts {
  const parts: Record<string, string> = {};
  for (const part of formatter.formatToParts(date)) parts[part.type] = part.value;
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    second: Number(parts.second),
  };
}

export function isValidIanaZone(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const zone = value.trim();
  if (!zone || zone.length > 64) return false;
  if (!/^[A-Za-z0-9_+\-/]+$/.test(zone)) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

export function normalizeTzOffsetMinutes(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" && !value.trim()) return null;
  const n = Number(value);
  if (!Number.isFinite(n) || !Number.isInteger(n)) return null;
  if (n < UTC_OFFSET_MIN_MINUTES || n > UTC_OFFSET_MAX_MINUTES) return null;
  return n;
}

export function resolveTzSpec(options: {
  tzOffsetMinutes?: number | null;
  cookieZone?: string | null;
}): TzSpec {
  const offset = normalizeTzOffsetMinutes(options.tzOffsetMinutes);
  if (offset !== null) return { kind: "offset", minutes: offset };
  if (isValidIanaZone(options.cookieZone)) {
    return { kind: "iana", zone: options.cookieZone.trim() };
  }
  return null;
}

export function zonedDateParts(ts: number, tz: TzSpec): ZonedDateParts {
  if (tz?.kind === "offset") {
    const shifted = new Date((ts + tz.minutes * 60) * 1000);
    return {
      year: shifted.getUTCFullYear(),
      month: shifted.getUTCMonth() + 1,
      day: shifted.getUTCDate(),
      hour: shifted.getUTCHours(),
      minute: shifted.getUTCMinutes(),
      second: shifted.getUTCSeconds(),
    };
  }
  return partsFromFormatter(partsFormatter(zoneNameFor(tz)), new Date(ts * 1000));
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

export function localDateFromTs(ts: number, tz: TzSpec): string {
  const parts = zonedDateParts(ts, tz);
  return `${pad2(parts.year).padStart(4, "0")}-${pad2(parts.month)}-${pad2(parts.day)}`;
}

export function localTimeFromTs(ts: number, tz: TzSpec, withSeconds = false): string {
  const parts = zonedDateParts(ts, tz);
  const base = `${pad2(parts.hour)}:${pad2(parts.minute)}`;
  return withSeconds ? `${base}:${pad2(parts.second)}` : base;
}

export function shiftReleaseDatesToLocal(
  games: readonly UpcomingGame[],
  tz: TzSpec
): UpcomingGame[] {
  if (!tz) return [...games];
  return games.map((game) => {
    // Manual dates are user-placed calendar cells: they win over the
    // timezone-derived date (a shifted game keeps the cell it was dropped on).
    if (game.dateSource === "manual") return game;
    const ts = game.releaseTs;
    if (typeof ts !== "number" || !game.releaseDate) return game;
    const localDate = localDateFromTs(ts, tz);
    if (localDate === game.releaseDate) return game;
    return { ...game, releaseDate: localDate, releaseYear: Number(localDate.slice(0, 4)) };
  });
}

export interface CountdownParts {
  days: number;
  hours: number;
  minutes: number;
}

export function countdownParts(targetTs: number, nowMs: number): CountdownParts | null {
  const diffMs = targetTs * 1000 - nowMs;
  if (!Number.isFinite(diffMs) || diffMs <= 0) return null;
  const totalMinutes = Math.floor(diffMs / 60_000);
  return {
    days: Math.floor(totalMinutes / 1440),
    hours: Math.floor((totalMinutes % 1440) / 60),
    minutes: totalMinutes % 60,
  };
}

export function formatCountdown(parts: CountdownParts): string {
  return `${String(parts.days).padStart(2, "0")}:${pad2(parts.hours)}:${pad2(parts.minutes)}`;
}

export function formatCountdownCompact(parts: CountdownParts, lang: Lang): string {
  const ru = lang === "ru";
  const items = [
    { value: parts.days, unit: ru ? "д" : "d", pad: false },
    { value: parts.hours, unit: ru ? "ч" : "h", pad: true },
    { value: parts.minutes, unit: ru ? "м" : "m", pad: true },
  ];
  let start = 0;
  while (start < items.length - 1 && items[start].value === 0) start += 1;
  return items
    .slice(start)
    .map((item) => `${item.pad ? pad2(item.value) : String(item.value)}${item.unit}`)
    .join(" ");
}

export function formatReleaseTimeAt(ts: number, tz: TzSpec, lang: Lang): string {
  const parts = zonedDateParts(ts, tz);
  if (lang === "ru") return `в ${pad2(parts.hour)}ч ${pad2(parts.minute)}м`;
  return `at ${pad2(parts.hour)}:${pad2(parts.minute)}`;
}

const WALL_CLOCK_DATE = /^\d{4}-\d{2}-\d{2}$/;
const WALL_CLOCK_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Absolute epoch seconds for a wall-clock date + "HH:MM" in the given zone.
 * Fixed offsets resolve exactly; IANA zones (and the PT fallback for null)
 * converge by correcting a UTC guess against the zone's own wall clock, so
 * DST edges land within an hour. Invalid input yields undefined.
 */
export function epochFromWallClock(date: string, time: string, tz: TzSpec): number | undefined {
  if (!WALL_CLOCK_DATE.test(date) || !WALL_CLOCK_TIME.test(time)) return undefined;
  const targetMs = Date.parse(`${date}T${time}:00Z`);
  if (!Number.isFinite(targetMs)) return undefined;
  if (tz?.kind === "offset") return Math.round((targetMs - tz.minutes * 60_000) / 1000);
  let guessMs = targetMs;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const parts = zonedDateParts(guessMs / 1000, tz);
    const wallMs = Date.parse(
      `${String(parts.year).padStart(4, "0")}-${pad2(parts.month)}-${pad2(parts.day)}T${pad2(parts.hour)}:${pad2(parts.minute)}:00Z`
    );
    const deltaMs = targetMs - wallMs;
    if (deltaMs === 0) break;
    guessMs += deltaMs;
  }
  return Math.round(guessMs / 1000);
}