import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildIcsCalendar } from "../lib/ical.ts";
import { mergeManualReleaseDates } from "../lib/manual-release-dates-core.ts";
import type { TzSpec } from "../lib/release-time-core.ts";
import type { UpcomingGame } from "../lib/types.ts";

const GENERATED_AT = new Date("2026-12-10T00:00:00.000Z");

function game(appid: number, releaseDate: string, releaseTs?: number): UpcomingGame {
  return {
    appid,
    name: `Game ${appid}`,
    sources: ["wishlist"],
    releaseDate,
    releaseTs,
    dateSource: typeof releaseTs === "number" ? "steam" : "manual",
    steamUrl: `https://store.steampowered.com/app/${appid}/`,
  };
}

const unfold = (ics: string) => ics.replace(/\r\n[ \t]/g, "");
const triggers = (ics: string) =>
  unfold(ics)
    .split("\r\n")
    .filter((line) => line.startsWith("TRIGGER:"))
    .map((line) => line.slice("TRIGGER:".length));

test("a game with an exact release instant becomes a timed Zulu event with two alarms", () => {
  // 09:00 UTC on 2027-03-12; +05:00 zone sees 14:00 local, so 10:00 local is 05:00Z (-4h).
  const ics = buildIcsCalendar(
    [game(101, "2027-03-12", Date.parse("2027-03-12T09:00:00Z") / 1000)],
    GENERATED_AT,
    { kind: "offset", minutes: 300 }
  );
  const unfolded = unfold(ics);
  assert.ok(unfolded.includes("DTSTART:20270312T090000Z"));
  assert.ok(!unfolded.includes("DTSTART;VALUE=DATE:"));
  assert.deepEqual(triggers(ics), ["-PT0S", "-PT4H"]);
  assert.ok(unfolded.includes("DESCRIPTION:Release time: Game 101"));
  assert.ok(unfolded.includes("DESCRIPTION:Release day 10:00: Game 101"));
});

test("without a request tz the 10:00 alarm falls back to the store PT zone", () => {
  // 05:00Z on 2027-01-15 is 21:00 PST on 2027-01-14 in LA, so the local release
  // day is 2027-01-14 and 10:00 PST (18:00Z) is 11 hours BEFORE the instant.
  const ics = buildIcsCalendar(
    [game(101, "2027-01-15", Date.parse("2027-01-15T05:00:00Z") / 1000)],
    GENERATED_AT
  );
  assert.ok(unfold(ics).includes("DTSTART:20270115T050000Z"));
  assert.deepEqual(triggers(ics), ["-PT0S", "-PT11H"]);
});

test("the 10:00 alarm keeps minutes and handles half-hour zones", () => {
  // 09:00Z in +05:30 is 14:30 local; 10:00 +05:30 is 04:30Z (-4h30m).
  const ics = buildIcsCalendar(
    [game(101, "2027-03-12", Date.parse("2027-03-12T09:00:00Z") / 1000)],
    GENERATED_AT,
    { kind: "offset", minutes: 330 }
  );
  assert.deepEqual(triggers(ics), ["-PT0S", "-PT4H30M"]);
});

test("the 10:00 alarm is DST-safe on the US spring-forward day", () => {
  // 17:00Z on 2027-03-14 is 10:00 PDT; 10:00 PDT is 17:00Z, so the trigger is PT0S.
  const ics = buildIcsCalendar(
    [game(101, "2027-03-14", Date.parse("2027-03-14T17:00:00Z") / 1000)],
    GENERATED_AT,
    { kind: "iana", zone: "America/Los_Angeles" } as TzSpec
  );
  assert.deepEqual(triggers(ics), ["-PT0S", "PT0S"]);
});

test("games without an exact instant stay all-day with the legacy PT10H alarm", () => {
  const ics = buildIcsCalendar([game(101, "2027-03-12")], GENERATED_AT);
  const unfolded = unfold(ics);
  assert.ok(unfolded.includes("DTSTART;VALUE=DATE:20270312"));
  assert.ok(!unfolded.includes("DTSTART:2027"));
  assert.deepEqual(triggers(ics), ["PT10H"]);
});

test("a custom wall-clock time flows through the merge into a timed ICS event", () => {
  const tz: TzSpec = { kind: "offset", minutes: 0 };
  const merged = mergeManualReleaseDates(
    [game(101, "2027-03-12", Date.parse("2027-03-12T14:00:00Z") / 1000)],
    [{ appid: 101, releaseDate: "2027-03-12", releaseTime: "09:30", name: "Game 101", createdAt: 1 }],
    tz
  );
  assert.equal(merged?.[0]?.releaseTs, Date.parse("2027-03-12T09:30:00Z") / 1000);
  const ics = buildIcsCalendar(merged!, GENERATED_AT, tz);
  const unfolded = unfold(ics);
  assert.ok(unfolded.includes("DTSTART:20270312T093000Z"));
  // 10:00 UTC on the release day is 30 minutes after the 09:30 instant.
  assert.deepEqual(triggers(ics), ["-PT0S", "PT30M"]);
});

test("the ics route and bridge resolve the saved release time zone for the feed", () => {
  const route = readFileSync(new URL("../app/calendar/ics/route.ts", import.meta.url), "utf8");
  const bridge = readFileSync(new URL("../lib/calendar-bridge.ts", import.meta.url), "utf8");
  for (const source of [route, bridge]) {
    assert.match(source, /getUserPreferences\(/);
    assert.match(source, /resolveTzSpec\(\{ tzOffsetMinutes: prefs\?\.tzOffsetMinutes, cookieZone: null \}\)/);
    assert.match(source, /loadCalendarFeedDataUncached\(session, tz\)/);
    assert.match(source, /buildIcsCalendar\(result\.games, new Date\(\), tz\)/);
  }
});