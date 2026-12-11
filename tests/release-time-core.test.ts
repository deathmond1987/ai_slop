import test from "node:test";
import assert from "node:assert/strict";
import {
  UTC_OFFSET_MAX_MINUTES,
  UTC_OFFSET_MIN_MINUTES,
  countdownParts,
  epochFromWallClock,
  formatCountdown,
  formatCountdownCompact,
  formatReleaseTimeAt,
  isValidIanaZone,
  localDateFromTs,
  localTimeFromTs,
  normalizeTzOffsetMinutes,
  resolveTzSpec,
  shiftReleaseDatesToLocal,
  zonedDateParts,
} from "../lib/release-time-core.ts";
import type { UpcomingGame } from "../lib/types.ts";

const STVH_TS = Math.floor(Date.parse("2027-01-15T05:00:00.000Z") / 1000);
const FIXED_NOW_MS = Date.parse("2027-01-10T12:00:00.000Z");

test("normalizeTzOffsetMinutes accepts only whole minutes inside UTC-12..UTC+14", () => {
  assert.equal(normalizeTzOffsetMinutes(300), 300);
  assert.equal(normalizeTzOffsetMinutes(0), 0);
  assert.equal(normalizeTzOffsetMinutes(UTC_OFFSET_MIN_MINUTES), -720);
  assert.equal(normalizeTzOffsetMinutes(UTC_OFFSET_MAX_MINUTES), 840);
  assert.equal(normalizeTzOffsetMinutes(841), null);
  assert.equal(normalizeTzOffsetMinutes(-721), null);
  assert.equal(normalizeTzOffsetMinutes(30.5), null);
  assert.equal(normalizeTzOffsetMinutes("300"), 300);
  assert.equal(normalizeTzOffsetMinutes(null), null);
  assert.equal(normalizeTzOffsetMinutes(undefined), null);
  assert.equal(normalizeTzOffsetMinutes("abc"), null);
});

test("isValidIanaZone accepts known zones and rejects junk", () => {
  assert.ok(isValidIanaZone("UTC"));
  assert.ok(isValidIanaZone("Asia/Almaty"));
  assert.ok(isValidIanaZone("America/Los_Angeles"));
  assert.ok(isValidIanaZone("Etc/GMT+5"));
  assert.ok(!isValidIanaZone("Not/AZone"));
  assert.ok(!isValidIanaZone(""));
  assert.ok(!isValidIanaZone("   "));
  assert.ok(!isValidIanaZone(null));
  assert.ok(!isValidIanaZone("Asia/Almaty; drop table"));
  assert.ok(!isValidIanaZone("a".repeat(65)));
});

test("resolveTzSpec prefers the saved offset, then the cookie zone, then null", () => {
  assert.deepEqual(resolveTzSpec({ tzOffsetMinutes: 300, cookieZone: "America/Los_Angeles" }), {
    kind: "offset",
    minutes: 300,
  });
  assert.deepEqual(resolveTzSpec({ tzOffsetMinutes: null, cookieZone: "Asia/Almaty" }), {
    kind: "iana",
    zone: "Asia/Almaty",
  });
  assert.deepEqual(resolveTzSpec({ tzOffsetMinutes: 999, cookieZone: "Asia/Almaty" }), {
    kind: "iana",
    zone: "Asia/Almaty",
  });
  assert.equal(resolveTzSpec({ tzOffsetMinutes: null, cookieZone: "Mars/Olympus" }), null);
  assert.equal(resolveTzSpec({}), null);
});

test("zonedDateParts reads fixed offsets and IANA zones", () => {
  assert.deepEqual(zonedDateParts(STVH_TS, { kind: "offset", minutes: 300 }), {
    year: 2027,
    month: 1,
    day: 15,
    hour: 10,
    minute: 0,
    second: 0,
  });
  assert.deepEqual(zonedDateParts(STVH_TS, { kind: "iana", zone: "Asia/Almaty" }), {
    year: 2027,
    month: 1,
    day: 15,
    hour: 10,
    minute: 0,
    second: 0,
  });
  assert.deepEqual(zonedDateParts(STVH_TS, { kind: "iana", zone: "America/Los_Angeles" }), {
    year: 2027,
    month: 1,
    day: 14,
    hour: 21,
    minute: 0,
    second: 0,
  });
});

test("localDateFromTs and localTimeFromTs format per timezone", () => {
  const almaty = { kind: "offset" as const, minutes: 300 };
  const utc = { kind: "offset" as const, minutes: 0 };
  const la = { kind: "iana" as const, zone: "America/Los_Angeles" };
  assert.equal(localDateFromTs(STVH_TS, almaty), "2027-01-15");
  assert.equal(localTimeFromTs(STVH_TS, almaty), "10:00");
  assert.equal(localTimeFromTs(STVH_TS, almaty, true), "10:00:00");
  assert.equal(localDateFromTs(STVH_TS, utc), "2027-01-15");
  assert.equal(localTimeFromTs(STVH_TS, utc), "05:00");
  assert.equal(localDateFromTs(STVH_TS, la), "2027-01-14");
  assert.equal(localTimeFromTs(STVH_TS, la), "21:00");
  assert.equal(localDateFromTs(STVH_TS, null), "2027-01-14");
});

test("epochFromWallClock resolves fixed offsets exactly", () => {
  const almaty = { kind: "offset" as const, minutes: 300 };
  const ts = epochFromWallClock("2027-01-15", "14:05", almaty);
  assert.equal(ts, Date.UTC(2027, 0, 15, 9, 5) / 1000);
  assert.equal(localTimeFromTs(ts!, almaty), "14:05");
  assert.equal(localDateFromTs(ts!, almaty), "2027-01-15");
});

test("epochFromWallClock resolves IANA zones and the null PT fallback", () => {
  const la = { kind: "iana" as const, zone: "America/Los_Angeles" };
  const ts = epochFromWallClock("2027-01-15", "10:00", la);
  // Mid-January in Los Angeles is PST (UTC-8).
  assert.equal(ts, Date.UTC(2027, 0, 15, 18, 0) / 1000);
  assert.equal(localTimeFromTs(ts!, la), "10:00");
  assert.equal(localDateFromTs(ts!, la), "2027-01-15");
  assert.equal(epochFromWallClock("2027-01-15", "10:00", null), ts);
});

test("epochFromWallClock keeps the DST spring day on the entered wall clock", () => {
  const la = { kind: "iana" as const, zone: "America/Los_Angeles" };
  // 2027-03-14 is the US DST switch; 10:00 local exists and is PDT (UTC-7).
  const ts = epochFromWallClock("2027-03-14", "10:00", la);
  assert.equal(ts, Date.UTC(2027, 2, 14, 17, 0) / 1000);
  assert.equal(localTimeFromTs(ts!, la), "10:00");
  assert.equal(localDateFromTs(ts!, la), "2027-03-14");
});

test("epochFromWallClock rejects malformed date or time input", () => {
  assert.equal(epochFromWallClock("2027-1-15", "10:00", null), undefined);
  assert.equal(epochFromWallClock("2027-01-15", "24:00", null), undefined);
  assert.equal(epochFromWallClock("2027-01-15", "10:5", null), undefined);
  assert.equal(epochFromWallClock("2027-13-45", "10:00", null), undefined);
  assert.equal(
    epochFromWallClock("not-a-date", "10:00", { kind: "offset" as const, minutes: 60 }),
    undefined
  );
});

test("shiftReleaseDatesToLocal moves exact-release games and keeps the rest", () => {
  const games: UpcomingGame[] = [
    {
      appid: 1,
      name: "Exact",
      sources: ["wishlist"],
      releaseDate: "2027-01-14",
      releaseYear: 2027,
      dateSource: "steam",
      releaseTs: STVH_TS,
      steamUrl: "https://store.steampowered.com/app/1/",
    },
    {
      appid: 2,
      name: "Manual",
      sources: ["library"],
      releaseDate: "2027-06-01",
      dateSource: "manual",
      fromEarlyAccess: true,
      steamUrl: "https://store.steampowered.com/app/2/",
    },
    {
      appid: 3,
      name: "Year only",
      sources: ["wishlist"],
      releaseDate: null,
      releaseYear: 2027,
      dateSource: "steamYear",
      steamUrl: "https://store.steampowered.com/app/3/",
    },
  ];
  const shifted = shiftReleaseDatesToLocal(games, { kind: "offset", minutes: 300 });
  assert.equal(shifted[0].releaseDate, "2027-01-15");
  assert.equal(shifted[0].releaseYear, 2027);
  assert.equal(shifted[1].releaseDate, "2027-06-01");
  assert.equal(shifted[2].releaseDate, null);
  assert.equal(games[0].releaseDate, "2027-01-14");
  const unchanged = shiftReleaseDatesToLocal(games, null);
  assert.equal(unchanged[0].releaseDate, "2027-01-14");
});

test("shiftReleaseDatesToLocal never moves manual dates, even with a releaseTs", () => {
  const games: UpcomingGame[] = [
    {
      appid: 4,
      name: "Shifted",
      sources: ["library"],
      releaseDate: "2027-01-12",
      releaseYear: 2027,
      dateSource: "manual",
      fromEarlyAccess: true,
      // 2027-01-12 16:00 UTC becomes 2027-01-13 in UTC+14 — without the
      // manual guard the card would leave the cell it was dropped on.
      releaseTs: Math.floor(Date.parse("2027-01-12T16:00:00.000Z") / 1000),
      steamUrl: "https://store.steampowered.com/app/4/",
    },
  ];
  const shifted = shiftReleaseDatesToLocal(games, { kind: "offset", minutes: 840 });
  assert.equal(shifted[0].releaseDate, "2027-01-12");
  assert.equal(shifted[0].releaseTs, games[0].releaseTs);
});

test("countdownParts breaks the remaining time into DD:HH:MM", () => {
  assert.deepEqual(countdownParts(STVH_TS, FIXED_NOW_MS), {
    days: 4,
    hours: 17,
    minutes: 0,
  });
  assert.deepEqual(countdownParts(STVH_TS, Date.parse("2027-01-15T04:59:00.000Z")), {
    days: 0,
    hours: 0,
    minutes: 1,
  });
  assert.equal(countdownParts(STVH_TS, Date.parse("2027-01-15T05:00:00.000Z")), null);
  assert.equal(countdownParts(STVH_TS, Date.parse("2027-01-16T00:00:00.000Z")), null);
});

test("formatCountdown zero-pads days, hours and minutes", () => {
  assert.equal(formatCountdown({ days: 4, hours: 17, minutes: 0 }), "04:17:00");
  assert.equal(formatCountdown({ days: 34, hours: 21, minutes: 5 }), "34:21:05");
  assert.equal(formatCountdown({ days: 100, hours: 0, minutes: 0 }), "100:00:00");
});

test("formatCountdownCompact renders localized units and drops leading zeros", () => {
  assert.equal(formatCountdownCompact({ days: 63, hours: 20, minutes: 40 }, "ru"), "63д 20ч 40м");
  assert.equal(formatCountdownCompact({ days: 63, hours: 20, minutes: 40 }, "en"), "63d 20h 40m");
  assert.equal(formatCountdownCompact({ days: 0, hours: 17, minutes: 0 }, "ru"), "17ч 00м");
  assert.equal(formatCountdownCompact({ days: 0, hours: 0, minutes: 5 }, "en"), "05m");
  assert.equal(formatCountdownCompact({ days: 63, hours: 0, minutes: 40 }, "ru"), "63д 00ч 40м");
  assert.equal(formatCountdownCompact({ days: 0, hours: 0, minutes: 0 }, "ru"), "00м");
});

test("formatReleaseTimeAt renders the localized release time", () => {
  const utc = { kind: "offset" as const, minutes: 0 };
  const la = { kind: "iana" as const, zone: "America/Los_Angeles" };
  assert.equal(formatReleaseTimeAt(STVH_TS, utc, "ru"), "в 05ч 00м");
  assert.equal(formatReleaseTimeAt(STVH_TS, utc, "en"), "at 05:00");
  assert.equal(formatReleaseTimeAt(STVH_TS, la, "ru"), "в 21ч 00м");
  assert.equal(formatReleaseTimeAt(STVH_TS, null, "en"), "at 21:00");
});