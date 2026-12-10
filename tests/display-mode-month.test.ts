import test from "node:test";
import assert from "node:assert/strict";
import { parseMonth } from "../lib/display-mode-core.ts";

function currentDefault() {
  const today = new Date();
  return { year: today.getUTCFullYear(), month1: today.getUTCMonth() + 1 };
}

test("parseMonth accepts valid months inside the year window", () => {
  const year = new Date().getUTCFullYear();
  assert.deepEqual(parseMonth(`${year}-06`), { year, month1: 6 });
  assert.deepEqual(parseMonth("1970-12"), { year: 1970, month1: 12 });
  assert.deepEqual(parseMonth(`${year + 50}-01`), { year: year + 50, month1: 1 });
});

test("parseMonth rejects years outside the window with the current default", () => {
  const def = currentDefault();
  const year = new Date().getUTCFullYear();
  assert.deepEqual(parseMonth("0000-01"), def);
  assert.deepEqual(parseMonth("1969-05"), def);
  assert.deepEqual(parseMonth(`${year + 51}-01`), def);
  assert.deepEqual(parseMonth("9999-12"), def);
});

test("parseMonth keeps malformed input and array params on the default", () => {
  const def = currentDefault();
  const year = new Date().getUTCFullYear();
  assert.deepEqual(parseMonth(undefined), def);
  assert.deepEqual(parseMonth("garbage"), def);
  assert.deepEqual(parseMonth("2026-13"), def);
  assert.deepEqual(parseMonth("2026-1"), def);
  assert.deepEqual(parseMonth([`${year}-07`, "2025-01"]), { year, month1: 7 });
});