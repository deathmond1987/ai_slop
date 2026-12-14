import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildIcsCalendar, icsContentHash } from "../lib/ical.ts";
import type { UpcomingGame } from "../lib/types.ts";

function game(appid: number, releaseDate: string): UpcomingGame {
  return {
    appid,
    name: `Game ${appid}`,
    sources: ["wishlist"],
    releaseDate,
    dateSource: "steam",
    steamUrl: `https://store.steampowered.com/app/${appid}/`,
  };
}

test("N-19: the content hash ignores the generated-at DTSTAMP stamp", () => {
  const games = [game(101, "2026-12-03"), game(102, "2027-01-15")];
  const first = buildIcsCalendar(games, new Date("2026-12-10T00:00:00.000Z"));
  const second = buildIcsCalendar(games, new Date("2026-12-14T12:34:56.000Z"));
  assert.notEqual(first, second);
  assert.equal(icsContentHash(first), icsContentHash(second));
});

test("N-19: different game content still produces a different hash", () => {
  const generatedAt = new Date("2026-12-10T00:00:00.000Z");
  assert.notEqual(
    icsContentHash(buildIcsCalendar([game(101, "2026-12-03")], generatedAt)),
    icsContentHash(buildIcsCalendar([game(102, "2026-12-03")], generatedAt))
  );
});

test("N-19: the bridge computes the dedupe hash from the ICS content helper", () => {
  const bridge = readFileSync(new URL("../lib/calendar-bridge.ts", import.meta.url), "utf8");
  assert.match(bridge, /const hash = icsContentHash\(ics\);/);
  assert.doesNotMatch(bridge, /createHash\("sha256"\)\.update\(ics\)/);
});