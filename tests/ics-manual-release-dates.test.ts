import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildIcsCalendar } from "../lib/ical.ts";
import { mergeManualReleaseDates } from "../lib/manual-release-dates-core.ts";
import type { UpcomingGame } from "../lib/types.ts";

const icsRouteSource = readFileSync(
  new URL("../app/calendar/ics/route.ts", import.meta.url),
  "utf8"
);
const bridgeSource = readFileSync(
  new URL("../lib/calendar-bridge.ts", import.meta.url),
  "utf8"
);
const feedDataSource = readFileSync(
  new URL("../lib/calendar-feed-data.ts", import.meta.url),
  "utf8"
);

test("ics feed route and bridge push build from the manual-dates merged game set", () => {
  assert.match(icsRouteSource, /loadCalendarFeedDataUncached\(session, tz\)/);
  assert.match(bridgeSource, /loadCalendarFeedDataUncached\(session, tz\)/);
  assert.match(feedDataSource, /export async function loadCalendarFeedDataUncached/);
  assert.doesNotMatch(icsRouteSource, /collectUpcoming/);
  assert.doesNotMatch(bridgeSource, /collectUpcoming/);
});

test("manual release dates replace Steam dates and add missing games to the ICS", () => {
  const collected: UpcomingGame[] = [
    {
      appid: 101,
      name: "Wishlist Game",
      sources: ["wishlist"],
      releaseDate: "2026-12-03",
      dateSource: "steam",
      steamUrl: "https://store.steampowered.com/app/101/",
    },
  ];
  const games = mergeManualReleaseDates(collected, [
    { appid: 101, releaseDate: "2027-06-01", name: "Wishlist Game", createdAt: 1 },
    { appid: 202, releaseDate: "2027-03-15", name: "Titan Quest 3", createdAt: 2 },
  ]);

  const ics = buildIcsCalendar(games, new Date("2026-12-10T00:00:00.000Z"));
  const unfolded = ics.replace(/\r\n[ \t]/g, "");

  assert.equal((ics.match(/BEGIN:VEVENT/g) ?? []).length, 2);
  assert.ok(unfolded.includes("SUMMARY:Titan Quest 3"));
  assert.ok(unfolded.includes("DTSTART;VALUE=DATE:20270315"));
  assert.ok(unfolded.includes("DTSTART;VALUE=DATE:20270601"));
  assert.ok(!unfolded.includes("20261203"));
  assert.ok(unfolded.includes("Date source: Manual"));
  assert.ok(ics.endsWith("END:VCALENDAR\r\n"));
});
test("a manual release date override keeps the release time shifted to the manual date", () => {
  const collected: UpcomingGame[] = [
    {
      appid: 101,
      name: "Wishlist Game",
      sources: ["wishlist"],
      releaseDate: "2026-12-03",
      releaseTs: 1796346000,
      dateSource: "steam",
      steamUrl: "https://store.steampowered.com/app/101/",
    },
  ];
  const [merged] = mergeManualReleaseDates(collected, [
    { appid: 101, releaseDate: "2027-06-01", name: "Wishlist Game", createdAt: 1 },
  ]);
  assert.equal(merged?.releaseDate, "2027-06-01");
  assert.equal(merged?.dateSource, "manual");
  const shiftDays = Math.round(
    (Date.parse("2027-06-01T00:00:00Z") - Date.parse("2026-12-03T00:00:00Z")) / 86_400_000
  );
  assert.equal(merged?.releaseTs, 1796346000 + shiftDays * 86_400);
});
