import assert from "node:assert/strict";
import test from "node:test";

import {
  calendarFeedPath,
  calendarFeedUrl,
  googleCalendarImportUrl,
  webcalFeedUrl,
} from "../lib/calendar-feed-link.ts";

test("calendar feed path encodes token", () => {
  assert.equal(calendarFeedPath("abc+/="), "/calendar/ics?token=abc%2B%2F%3D");
});

test("calendar feed url uses external origin", () => {
  assert.equal(
    calendarFeedUrl("http://localhost:3000", "abc"),
    "http://localhost:3000/calendar/ics?token=abc"
  );
});

test("webcal feed url swaps the https scheme", () => {
  assert.equal(
    webcalFeedUrl("https://example.com/f/abc"),
    "webcal://example.com/f/abc",
  );
  assert.equal(
    webcalFeedUrl("http://localhost:3000/calendar/ics?token=abc"),
    "webcal://localhost:3000/calendar/ics?token=abc",
  );
});

test("google calendar import url wraps the webcal feed url in cid", () => {
  assert.equal(
    googleCalendarImportUrl("https://ksidio.duckdns.org/f/ELaWSK1GVcr0R0B7X_Ggg6vgzHRoU9DV"),
    "https://calendar.google.com/calendar/r?cid=webcal%3A%2F%2Fksidio.duckdns.org%2Ff%2FELaWSK1GVcr0R0B7X_Ggg6vgzHRoU9DV",
  );
});
