import test from "node:test";
import assert from "node:assert/strict";
import {
  dayShiftBetween,
  mergeManualReleaseDates,
} from "../lib/manual-release-dates-core.ts";
import type { ManualReleaseDateEntry } from "../lib/manual-release-dates-core.ts";
import { localDateFromTs, localTimeFromTs } from "../lib/release-time-core.ts";
import type { UpcomingGame } from "../lib/types.ts";

// 2027-03-15 08:00 America/Los_Angeles (PST, UTC-8) as a Steam releaseTs.
const PT_MORNING_2027_03_15 = Date.UTC(2027, 2, 15, 16, 0, 0) / 1000;
const PT_MORNING_2027_03_12 = Date.UTC(2027, 2, 12, 16, 0, 0) / 1000;
const PT_MORNING_2027_03_20 = Date.UTC(2027, 2, 20, 16, 0, 0) / 1000;

function collectedGame(overrides: Partial<UpcomingGame> = {}): UpcomingGame {
  return {
    appid: 101,
    name: "Wishlist Game",
    sources: ["wishlist"],
    releaseDate: "2027-03-15",
    releaseTs: PT_MORNING_2027_03_15,
    dateSource: "steam",
    steamUrl: "https://store.steampowered.com/app/101/",
    ...overrides,
  };
}

function entry(overrides: Partial<ManualReleaseDateEntry> = {}): ManualReleaseDateEntry {
  return {
    appid: 101,
    releaseDate: "2027-03-12",
    name: "Wishlist Game",
    createdAt: 1,
    ...overrides,
  };
}

test("dayShiftBetween counts whole days across months and years", () => {
  assert.equal(dayShiftBetween("2027-03-15", "2027-03-12"), -3);
  assert.equal(dayShiftBetween("2027-03-15", "2027-03-20"), 5);
  assert.equal(dayShiftBetween("2027-03-15", "2027-03-15"), 0);
  assert.equal(dayShiftBetween("2026-12-30", "2027-01-02"), 3);
  assert.equal(dayShiftBetween("2027-01-02", "2026-12-28"), -5);
  assert.equal(dayShiftBetween(null, "2027-03-12"), undefined);
  assert.equal(dayShiftBetween("not-a-date", "2027-03-12"), undefined);
});

test("dragging a game back keeps the release time and moves the date to the cell", () => {
  const [merged] = mergeManualReleaseDates([collectedGame()], [entry()]);
  assert.equal(merged?.releaseDate, "2027-03-12");
  assert.equal(merged?.dateSource, "manual");
  assert.equal(merged?.fromEarlyAccess, true);
  assert.equal(merged?.releaseTs, PT_MORNING_2027_03_12);
});

test("dragging a game forward shifts the timestamp by the same days", () => {
  const [merged] = mergeManualReleaseDates([collectedGame()], [entry({ releaseDate: "2027-03-20" })]);
  assert.equal(merged?.releaseTs, PT_MORNING_2027_03_20);
});

test("dropping a game on its own date keeps the exact timestamp", () => {
  const [merged] = mergeManualReleaseDates([collectedGame()], [entry({ releaseDate: "2027-03-15" })]);
  assert.equal(merged?.releaseTs, PT_MORNING_2027_03_15);
});

test("a game without a precise release timestamp stays date-only", () => {
  const game = collectedGame({ releaseTs: undefined });
  const [merged] = mergeManualReleaseDates([game], [entry()]);
  assert.equal(merged?.releaseDate, "2027-03-12");
  assert.equal(merged?.releaseTs, undefined);
});

test("shifting across a year boundary syncs releaseYear with the manual date", () => {
  const game = collectedGame({ releaseDate: "2026-12-30", releaseTs: PT_MORNING_2027_03_15 });
  const [merged] = mergeManualReleaseDates([game], [entry({ releaseDate: "2027-01-02" })]);
  assert.equal(merged?.releaseYear, 2027);
  assert.equal(merged?.releaseTs, PT_MORNING_2027_03_15 + 3 * 86_400);
});

test("manual-only entries are appended without a timestamp", () => {
  const games = mergeManualReleaseDates([], [entry({ appid: 202, name: "Titan Quest 3" })]);
  assert.equal(games.length, 1);
  assert.equal(games[0]?.appid, 202);
  assert.equal(games[0]?.releaseDate, "2027-03-12");
  assert.equal(games[0]?.releaseTs, undefined);
  assert.equal(games[0]?.fromEarlyAccess, true);
});

test("games without a manual entry keep their Steam data", () => {
  const game = collectedGame();
  const [merged] = mergeManualReleaseDates([game], [entry({ appid: 999 })]);
  assert.equal(merged?.releaseDate, "2027-03-15");
  assert.equal(merged?.releaseTs, PT_MORNING_2027_03_15);
  assert.equal(merged?.dateSource, "steam");
});

test("a stored wall-clock time overrides the shifted Steam timestamp", () => {
  const la = { kind: "iana" as const, zone: "America/Los_Angeles" };
  const [merged] = mergeManualReleaseDates(
    [collectedGame()],
    [entry({ releaseDate: "2027-03-12", releaseTime: "14:05" })],
    la
  );
  assert.equal(merged?.releaseTime, "14:05");
  assert.equal(localDateFromTs(merged!.releaseTs!, la), "2027-03-12");
  assert.equal(localTimeFromTs(merged!.releaseTs!, la), "14:05");
});

test("wall-clock times fall back to the store PT zone without a request tz", () => {
  const [merged] = mergeManualReleaseDates([collectedGame()], [entry({ releaseTime: "10:00" })]);
  // The entry date 2027-03-12 is before the DST switch: 10:00 PT = 18:00Z.
  assert.equal(merged?.releaseTs, Date.UTC(2027, 2, 12, 18, 0) / 1000);
});

test("manual-only entries carry a custom time timestamp", () => {
  const almaty = { kind: "offset" as const, minutes: 300 };
  const [game] = mergeManualReleaseDates(
    [],
    [entry({ appid: 202, name: "Titan Quest 3", releaseTime: "09:30" })],
    almaty
  );
  assert.equal(game?.appid, 202);
  assert.equal(game?.releaseTime, "09:30");
  assert.equal(localDateFromTs(game!.releaseTs!, almaty), "2027-03-12");
  assert.equal(localTimeFromTs(game!.releaseTs!, almaty), "09:30");
});

test("an invalid custom time keeps the shifted Steam timestamp", () => {
  const [merged] = mergeManualReleaseDates([collectedGame()], [entry({ releaseTime: "25:00" })]);
  assert.equal(merged?.releaseTs, PT_MORNING_2027_03_12);
});