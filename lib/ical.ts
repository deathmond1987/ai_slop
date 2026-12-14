import { createHash } from "node:crypto";
import type { UpcomingGame } from "./types.ts";
import { epochFromWallClock, localDateFromTs, type TzSpec } from "./release-time-core.ts";
import { buildByDateMap, buildDateGroups } from "./calendar.ts";

function escapeIcs(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

function foldLine(line: string): string {
  if (Buffer.byteLength(line, "utf8") <= 75) return line;

  const lines: string[] = [];
  let current = "";
  let currentLength = 0;
  let first = true;

  for (const ch of Array.from(line)) {
    const chLength = Buffer.byteLength(ch, "utf8");
    const limit = first ? 75 : 74;

    if (currentLength + chLength > limit) {
      lines.push(current);
      current = ` ${ch}`;
      currentLength = 1 + chLength;
      first = false;
      continue;
    }

    current += ch;
    currentLength += chLength;
  }

  if (current) lines.push(current);
  return lines.join("\r\n");
}

function icsDate(iso: string): string {
  return iso.replace(/-/g, "");
}

function icsStamp(date: Date): string {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

export function icsContentHash(ics: string): string {
  const content = ics
    .split("\r\n")
    .filter((line) => !line.startsWith("DTSTAMP:"))
    .join("\r\n");
  return createHash("sha256").update(content).digest("hex");
}

const FULL_ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function hasExactReleaseDate(game: UpcomingGame): boolean {
  return typeof game.releaseDate === "string" && FULL_ISO_DATE_RE.test(game.releaseDate);
}

function sourceLabel(game: UpcomingGame): string {
  if (game.dateSource === "steam") return "Steam";
  if (game.dateSource === "steamYear") return "Steam (year only)";
  if (game.dateSource === "manual") return "Manual";
  return "Unknown";
}

/** Signed iCalendar duration from refMs to targetMs. */
function icsDuration(refMs: number, targetMs: number): string {
  const diffSec = Math.round((targetMs - refMs) / 1000);
  if (diffSec === 0) return "PT0S";
  const abs = Math.abs(diffSec);
  const hours = Math.floor(abs / 3600);
  const minutes = Math.floor((abs % 3600) / 60);
  const seconds = abs % 60;
  let time = "";
  if (hours) time += `${hours}H`;
  if (minutes) time += `${minutes}M`;
  if (seconds || (!hours && !minutes)) time += `${seconds}S`;
  return `${diffSec < 0 ? "-" : ""}PT${time}`;
}

/**
 * Duration from the release instant to 10:00 on the release day in the given
 * zone (DST-safe wall-clock resolution). undefined when the day cannot be built.
 */
function morningReleaseTrigger(releaseTs: number, tz: TzSpec | null): string | undefined {
  const day = localDateFromTs(releaseTs, tz);
  const target = epochFromWallClock(day, "10:00", tz);
  if (target === undefined) return undefined;
  return icsDuration(releaseTs * 1000, target * 1000);
}

function releaseAlarms(game: UpcomingGame, tz: TzSpec | null): string[] {
  const releaseTs =
    typeof game.releaseTs === "number" && Number.isFinite(game.releaseTs) ? game.releaseTs : null;
  if (releaseTs === null) {
    return [
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      `DESCRIPTION:${escapeIcs(`Release day: ${game.name}`)}`,
      "TRIGGER:PT10H",
      "END:VALARM",
    ];
  }
  const morning = morningReleaseTrigger(releaseTs, tz);
  return [
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${escapeIcs(`Release time: ${game.name}`)}`,
    "TRIGGER:-PT0S",
    "END:VALARM",
    ...(morning === undefined
      ? []
      : [
          "BEGIN:VALARM",
          "ACTION:DISPLAY",
          `DESCRIPTION:${escapeIcs(`Release day 10:00: ${game.name}`)}`,
          `TRIGGER:${morning}`,
          "END:VALARM",
        ]),
  ];
}

export function buildIcsCalendar(
  games: UpcomingGame[],
  generatedAt = new Date(),
  tz: TzSpec | null = null
): string {
  const stamp = icsStamp(generatedAt);
  const groups = buildDateGroups(buildByDateMap(games.filter(hasExactReleaseDate)));

  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Steam Calendar//Upcoming Releases//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:Steam Calendar",
    "X-WR-CALDESC:Upcoming Steam releases with exact release dates",
    "X-WR-TIMEZONE:UTC",
  ];

  for (const group of groups) {
    for (const game of group.games) {
      const descriptionParts = [
        `Steam: ${game.steamUrl}`,
        `Date source: ${sourceLabel(game)}`,
      ];

      if (game.sources.includes("wishlist")) descriptionParts.push("Source: wishlist");
      if (game.sources.includes("library")) descriptionParts.push("Source: library");
      if (game.developer) descriptionParts.push(`Developer: ${game.developer}`);
      if (game.publisher) descriptionParts.push(`Publisher: ${game.publisher}`);
      if (game.genres?.length) descriptionParts.push(`Genres: ${game.genres.join(", ")}`);

      const timedRelease =
        typeof game.releaseTs === "number" && Number.isFinite(game.releaseTs)
          ? game.releaseTs
          : null;
      const startLine =
        timedRelease === null
          ? `DTSTART;VALUE=DATE:${icsDate(group.iso)}`
          : `DTSTART:${icsStamp(new Date(timedRelease * 1000))}`;

      lines.push(
        "BEGIN:VEVENT",
        `UID:steam-calendar-${game.appid}-${group.iso}@steamcalendar`,
        `DTSTAMP:${stamp}`,
        startLine,
        `SUMMARY:${escapeIcs(game.name)}`,
        `DESCRIPTION:${escapeIcs(descriptionParts.join("\n"))}`,
        `URL:${escapeIcs(encodeURI(game.steamUrl))}`,
        ...releaseAlarms(game, tz),
        "END:VEVENT"
      );
    }
  }

  lines.push("END:VCALENDAR");
  return lines.map(foldLine).join("\r\n") + "\r\n";
}
