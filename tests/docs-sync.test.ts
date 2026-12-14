import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const overview = readFileSync(new URL("../docs/CODE_OVERVIEW.md", import.meta.url), "utf8");

test("L-14: CODE_OVERVIEW does not mention removed exports or stale cache prefixes", () => {
  for (const stale of [
    "parseISO",
    "upcomingCacheKeyFromContext",
    "upcoming:v5:",
    "upcoming:v6:",
  ]) {
    assert.ok(
      !overview.includes(stale),
      `CODE_OVERVIEW.md still mentions the removed symbol ${stale}`
    );
  }
});

test("L-14: CODE_OVERVIEW states the current cache prefix and documents the drop-save helper", () => {
  assert.ok(
    overview.includes("upcoming:v8:"),
    "the doc must state the current aggregate cache prefix"
  );
  assert.ok(
    overview.includes("day-drop-save"),
    "the extracted drop-save helper must be documented"
  );
});