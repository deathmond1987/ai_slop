import test from "node:test";
import assert from "node:assert/strict";

const { realReleaseDateFor } = await import("../lib/manual-release-dates-core.ts");

// 2026-06-30 20:00 PDT (UTC-7) = 2026-07-01T03:00:00Z.
const EVENING_PT_RELEASE_TS = 1_782_874_800;
// 2026-06-30 09:00 PDT (UTC-7) = 2026-06-30T16:00:00Z.
const MORNING_PT_RELEASE_TS = 1_782_835_200;
const AFTER_RELEASE = EVENING_PT_RELEASE_TS + 3_600;

test("L-04: realReleaseDateFor takes the day in the store zone, not UTC", () => {
  assert.equal(
    realReleaseDateFor(
      { earlyAccess: false, fullReleaseTs: EVENING_PT_RELEASE_TS },
      AFTER_RELEASE
    ),
    "2026-06-30",
    "an evening PT release must keep its Pacific calendar day"
  );
});

test("a morning PT release keeps the same day in both zones", () => {
  assert.equal(
    realReleaseDateFor(
      { earlyAccess: false, fullReleaseTs: MORNING_PT_RELEASE_TS },
      MORNING_PT_RELEASE_TS + 3_600
    ),
    "2026-06-30"
  );
});