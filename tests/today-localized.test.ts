import test from "node:test";
import assert from "node:assert/strict";
import { mock } from "node:test";
import { readFileSync } from "node:fs";
import { todayISO } from "../lib/calendar.ts";
import { parseMonth } from "../lib/display-mode-core.ts";
import type { TzSpec } from "../lib/release-time-core.ts";

const aucklandOffset: TzSpec = { kind: "offset", minutes: 720 };
const aucklandIana: TzSpec = { kind: "iana", zone: "Pacific/Auckland" };
const losAngelesOffset: TzSpec = { kind: "offset", minutes: -420 };

test("todayISO stays UTC without a tz and follows the user tz with one", () => {
  mock.timers.enable({ apis: ["Date"] });
  try {
    mock.timers.setTime(Date.parse("2026-05-31T13:00:00Z"));
    assert.equal(todayISO(), "2026-05-31");
    assert.equal(todayISO(null), "2026-05-31");
    assert.equal(todayISO(aucklandOffset), "2026-06-01");
    assert.equal(todayISO(aucklandIana), "2026-06-01");

    mock.timers.setTime(Date.parse("2026-06-01T05:00:00Z"));
    assert.equal(todayISO(), "2026-06-01");
    assert.equal(todayISO(losAngelesOffset), "2026-05-31");
  } finally {
    mock.timers.reset();
  }
});

test("parseMonth defaults to the user-local month", () => {
  mock.timers.enable({ apis: ["Date"] });
  try {
    mock.timers.setTime(Date.parse("2026-05-31T13:00:00Z"));
    assert.deepEqual(parseMonth(undefined), { year: 2026, month1: 5 });
    assert.deepEqual(parseMonth(undefined, aucklandOffset), { year: 2026, month1: 6 });
    assert.deepEqual(parseMonth(undefined, aucklandIana), { year: 2026, month1: 6 });
    assert.deepEqual(parseMonth("2026-06", aucklandOffset), { year: 2026, month1: 6 });
    assert.deepEqual(parseMonth("1969-05", aucklandOffset), { year: 2026, month1: 6 });
    assert.deepEqual(parseMonth("9999-12", aucklandOffset), { year: 2026, month1: 6 });
  } finally {
    mock.timers.reset();
  }
});

test("the calendar page and feed components pass the request tz through", () => {
  const page = readFileSync(new URL("../app/calendar/page.tsx", import.meta.url), "utf8");
  const feed = readFileSync(new URL("../components/CalendarFeed.tsx", import.meta.url), "utf8");
  const nav = readFileSync(new URL("../components/MonthNav.tsx", import.meta.url), "utf8");
  assert.match(page, /parseMonth\(sp\.month, tz\)/);
  assert.match(feed, /todayISO\(tz\)/);
  assert.match(feed, /<MonthTodayLink[^>]*tz=\{tz\}/);
  assert.match(nav, /localDateFromTs\(now\.getTime\(\) \/ 1000, tz\)/);
});