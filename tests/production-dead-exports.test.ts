import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("L-13: the dead parseISO export is removed from lib/calendar.ts", () => {
  assert.ok(
    !read("lib/calendar.ts").includes("export function parseISO"),
    "parseISO is dead in production and must be removed"
  );
});

test("L-13: the redundant upcomingCacheKeyFromContext export is removed", () => {
  assert.ok(
    !read("lib/aggregate-cache.ts").includes("upcomingCacheKeyFromContext"),
    "upcomingCacheKeyFromContext duplicates upcomingCacheKey and must be removed"
  );
});

test("L-13: the test-only reset seams stay exported and marked", () => {
  const rateLimit = read("lib/steam-rate-limit.ts");
  const retry = read("lib/app-details-retry.ts");
  assert.ok(rateLimit.includes("export function resetSteamStoreRateLimitState"));
  assert.ok(retry.includes("export function resetAppDetailsRetry"));
  assert.ok(
    rateLimit.includes("test-only seam"),
    "the rate-limit reset must be marked as a test-only seam"
  );
  assert.ok(
    retry.includes("test-only seam"),
    "the retry reset must be marked as a test-only seam"
  );
});

test("L-13: validity — removed symbols are gone at runtime, live ones stay", async () => {
  const calendar = (await import("../lib/calendar.ts")) as unknown as Record<string, unknown>;
  const aggregate = (await import("../lib/aggregate-cache.ts")) as unknown as Record<
    string,
    unknown
  >;
  const rateLimit = (await import("../lib/steam-rate-limit.ts")) as unknown as Record<
    string,
    unknown
  >;
  const retry = (await import("../lib/app-details-retry.ts")) as unknown as Record<
    string,
    unknown
  >;
  assert.ok(!("parseISO" in calendar), "parseISO must not be exported anymore");
  assert.ok(
    !("upcomingCacheKeyFromContext" in aggregate),
    "upcomingCacheKeyFromContext must not be exported anymore"
  );
  assert.equal(typeof aggregate.upcomingCacheKey, "function");
  assert.equal(typeof aggregate.upcomingCacheKeyFromHashes, "function");
  assert.equal(typeof rateLimit.resetSteamStoreRateLimitState, "function");
  assert.equal(typeof retry.resetAppDetailsRetry, "function");
});