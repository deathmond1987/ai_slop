import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("the by-dates list scrolls behind the view toggle bar without breaking the side panel", () => {
  const page = read("app/calendar/page.tsx");
  const globals = read("app/globals.css");
  const metrics = read("components/ViewportMetrics.tsx");

  assert.match(page, /className="calendar-view-bar relative z-10/);
  assert.ok(metrics.includes('document.querySelector(".calendar-view-bar")'));

  // The list section keeps the same 10px bar-to-feed gap as the grid view so the side
  // panel starts (and ends) at the same place as in the grid view.
  assert.ok(page.includes('<section className="flex flex-col gap-2">'));
  assert.ok(!page.includes('view === "list" ? "flex flex-col"'));

  // The list column keeps a single 1fr row so no dead auto row remains below the list.
  assert.match(
    globals,
    /html\.calendar-fit-viewport main \.calendar-feed-with-tbd > div\.calendar-feed-col-list \{[^}]*grid-template-rows: minmax\(0, 1fr\);/
  );

  // Main keeps its bottom padding in the list view: --fit-bottom-offset (footer + main
  // padding) drives the side panel tab-to-section gap, which must match the grid view.
  assert.doesNotMatch(
    globals,
    /body:has\(\.calendar-feed-col-list\) main \{[^}]*padding-bottom: 0;/
  );

  // The list column extends up over main's top padding (cards scroll above the toggle
  // bar too), down over main's bottom padding, and the scroll content is padded so the
  // first card starts at the grid-view content line (below bar + feed gap) at rest.
  assert.match(
    globals,
    /html\.calendar-fit-viewport body:has\(\.calendar-feed-col-list\) main \.calendar-feed-with-tbd > div\.calendar-feed-col-list \{[^}]*margin-top: calc\(-1 \* \(var\(--calendar-view-bar-height, 0px\) \+ var\(--calendar-feed-gap, 0px\) \+ var\(--main-top-padding, 0px\)\)\);[^}]*margin-bottom: calc\(-1 \* var\(--main-bottom-padding, 0px\)\);[^}]*height: calc\(100% \+ var\(--calendar-view-bar-height, 0px\) \+ var\(--calendar-feed-gap, 0px\) \+ var\(--main-top-padding, 0px\) \+ var\(--main-bottom-padding, 0px\)\);/
  );
  assert.match(
    globals,
    /html\.calendar-fit-viewport body:has\(\.calendar-feed-col-list\) main \.release-date-scroll \{[^}]*padding-top: calc\(var\(--calendar-view-bar-height, 0px\) \+ var\(--calendar-feed-gap, 0px\) \+ var\(--main-top-padding, 0px\)\);/
  );

  // The bar stays transparent: the toggle buttons keep their own opaque surfaces while
  // the cards scrolling behind them remain visible in the gaps (no painted band over
  // the experimental calendar background).
  assert.doesNotMatch(
    globals,
    /\.calendar-view-bar \{[^}]*background/
  );
});