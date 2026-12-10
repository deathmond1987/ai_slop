import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const upcomingSource = readFileSync(
  new URL("../lib/upcoming.ts", import.meta.url),
  "utf8"
);
const enDict = JSON.parse(
  readFileSync(new URL("../i18n/en.json", import.meta.url), "utf8")
) as Record<string, string>;
const ruDict = JSON.parse(
  readFileSync(new URL("../i18n/ru.json", import.meta.url), "utf8")
) as Record<string, string>;

test("wishlist collection failure is marked unknown instead of private", () => {
  assert.ok(upcomingSource.includes('candidates.wishlistStatus = "unknown"'));
  assert.ok(upcomingSource.includes('candidates.warnings.push("wishlistFailed")'));
  assert.ok(!upcomingSource.includes("candidates.wishlistPrivate = true"));
  assert.ok(!upcomingSource.includes('warnings.push("wishlistHidden")'));
});

test("wishlist failure result uses the transient cache ttl", () => {
  assert.ok(upcomingSource.includes('value.warnings.includes("wishlistFailed")'));
  assert.ok(upcomingSource.includes("TRANSIENT_UPCOMING_TTL_MS"));
});

test("error.wishlistFailed translation exists for both languages", () => {
  assert.equal(typeof enDict["error.wishlistFailed"], "string");
  assert.equal(typeof ruDict["error.wishlistFailed"], "string");
  assert.ok((enDict["error.wishlistFailed"] ?? "").length > 0);
  assert.ok((ruDict["error.wishlistFailed"] ?? "").length > 0);
});