import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../lib/app-details-retry.ts", import.meta.url), "utf8");

test("retry reschedules from the moment of scheduling, not the queue start", () => {
  // The processing loop awaits network retries between entries, so a `now`
  // captured at queue start makes tail entries due immediately (a burst).
  assert.match(source, /entry\.nextRetryAtMs = Date\.now\(\) \+ cfg\.delayMs/);
  assert.ok(!/entry\.nextRetryAtMs = now \+/.test(source));
});