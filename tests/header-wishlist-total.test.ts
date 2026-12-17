import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const layoutSource = readFileSync(new URL("../app/layout.tsx", import.meta.url), "utf8");
const appHeaderSource = readFileSync(new URL("../components/AppHeader.tsx", import.meta.url), "utf8");
const headerSource = readFileSync(new URL("../components/Header.tsx", import.meta.url), "utf8");
const counterSource = readFileSync(new URL("../components/WishlistPriceCounter.tsx", import.meta.url), "utf8");
const counterStatusSource = readFileSync(new URL("../components/wishlist-counter-status.ts", import.meta.url), "utf8");

test("root layout streams the full wishlist total to the header counter", () => {
  assert.ok(layoutSource.includes("<AppHeader"));
  assert.ok(appHeaderSource.includes("initialTotal={wishlistTotal}"));
  assert.ok(!/const\s+headerWishlistTotal\s*=/.test(layoutSource));
  assert.ok(!/const\s+headerWishlistTotal\s*=/.test(appHeaderSource));
  assert.ok(!/\.\.\.wishlistTotal,\s*items:\s*\[\]/.test(appHeaderSource));
  assert.ok(!/\.\.\.wishlistTotal,\s*discounts:\s*\[\]/.test(appHeaderSource));
});

test("header counter can open the wishlist modal from initial items", () => {
  assert.ok(counterStatusSource.includes("const items = total?.items ?? total?.discounts ?? [];"));
  assert.ok(counterSource.includes("if (items.length > 0) {"));
  assert.ok(counterSource.includes("<WishlistDiscountsModal"));
});

test("opening the wishlist modal refreshes prices in the background", () => {
  assert.match(
    counterSource,
    /setDiscountsOpen\(true\);\s*void loadTotal\(\{ force: true \}\);/,
    "the counter button must queue a force refresh when the modal opens"
  );

  const modalSource = readFileSync(
    new URL("../components/WishlistDiscountsModal.tsx", import.meta.url),
    "utf8"
  );
  assert.ok(
    modalSource.includes("refreshing") && modalSource.includes("<Spinner"),
    "the modal must show the shared spinner while the background refresh runs"
  );
  assert.ok(
    !modalSource.includes("closeLabel"),
    "the modal drops its close button in favor of the refresh spinner"
  );
  assert.ok(
    !counterSource.includes("refreshButton"),
    "the manual refresh button is gone: refresh happens automatically when the modal opens"
  );
});

test("counter status is built once without english label defaults", () => {
  assert.ok(counterStatusSource.includes("export function buildWishlistCounterStatus"));
  assert.ok(counterStatusSource.includes('kind: "money"'));
  assert.ok(counterStatusSource.includes('kind: "placeholder"'));
  assert.ok(counterSource.includes("buildWishlistCounterStatus(total, pending, refreshing, labels)"));
  assert.ok(!counterSource.includes('= "Refresh"'));
  assert.ok(!counterSource.includes('= "Refreshing…"'));
  assert.ok(!counterSource.includes('= "Calculating…"'));
  assert.ok(!counterSource.includes('= "Private"'));
  assert.ok(!counterSource.includes('= "Unavailable"'));
  assert.ok(headerSource.includes("labels={{"));
  assert.ok(headerSource.includes('label: t("header.wishlistTotal")'));
});
test("N-24: a force refresh during background polling is queued, not swallowed", () => {
  assert.ok(counterSource.includes("pendingForceRef"));
  assert.match(
    counterSource,
    /if \(inFlightRef\.current\) \{\s*if \(force\) \{\s*pendingForceRef\.current = true;\s*setRefreshing\(true\);\s*\}\s*return;\s*\}/,
    "the guard must queue a force refresh and show the spinner right away"
  );
  assert.match(
    counterSource,
    /if \(pendingForceRef\.current\) \{\s*pendingForceRef\.current = false;\s*void loadTotalRef\.current\?\.\(\{ force: true \}\);\s*\}/,
    "the finished request must drain the queued force refresh through the latest callback"
  );
  assert.match(
    counterSource,
    /inFlightRef\.current = false;\s*pendingForceRef\.current = false;/,
    "the effect cleanup must drop a queued force refresh"
  );
});
