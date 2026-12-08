import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isValidFeedToken, isValidIcs, parseGeneratedAt } from "../lib/validation.mjs";

describe("feed token validation", () => {
  it("accepts base64url tokens of valid length", () => {
    assert.equal(isValidFeedToken("a".repeat(16)), true);
    assert.equal(isValidFeedToken("AbC-_0".repeat(4) + "yz"), true);
    assert.equal(isValidFeedToken("x".repeat(128)), true);
  });

  it("rejects tokens that are too short, too long or malformed", () => {
    assert.equal(isValidFeedToken("a".repeat(15)), false);
    assert.equal(isValidFeedToken("a".repeat(129)), false);
    assert.equal(isValidFeedToken("has space and dots!.eyJ"), false);
    assert.equal(isValidFeedToken(""), false);
    assert.equal(isValidFeedToken(undefined), false);
    assert.equal(isValidFeedToken(12345), false);
  });
});

describe("ics validation", () => {
  it("accepts calendars even with leading whitespace", () => {
    assert.equal(isValidIcs("\n  BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n"), true);
  });

  it("rejects payloads that are not complete calendars", () => {
    assert.equal(isValidIcs("BEGIN:VEVENT\nEND:VEVENT"), false);
    assert.equal(isValidIcs("BEGIN:VCALENDAR\nVERSION:2.0"), false);
    assert.equal(isValidIcs(""), false);
    assert.equal(isValidIcs("not a calendar at all"), false);
    assert.equal(isValidIcs(null), false);
    assert.equal(isValidIcs(undefined), false);
  });
});

describe("generatedAt parsing", () => {
  it("keeps finite numbers and numeric strings as epoch millis", () => {
    assert.equal(parseGeneratedAt(1700000000000), 1700000000000);
    assert.equal(parseGeneratedAt("1700000000000"), 1700000000000);
    assert.equal(parseGeneratedAt(1.9), 1);
  });

  it("parses ISO date strings", () => {
    assert.equal(parseGeneratedAt("2027-01-15T00:00:00.000Z"), Date.parse("2027-01-15T00:00:00.000Z"));
  });

  it("returns null for missing or invalid values", () => {
    assert.equal(parseGeneratedAt(null), null);
    assert.equal(parseGeneratedAt(undefined), null);
    assert.equal(parseGeneratedAt(""), null);
    assert.equal(parseGeneratedAt("   "), null);
    assert.equal(parseGeneratedAt("garbage"), null);
    assert.equal(parseGeneratedAt(Number.NaN), null);
    assert.equal(parseGeneratedAt({}), null);
  });
});