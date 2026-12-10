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

  // The list column extends up behind the view toggle bar and the scroll content is
  // padded so the first card starts below the bar at rest.
  assert.match(
    globals,
    /html\.calendar-fit-viewport body:has\(\.calendar-feed-col-list\) main \.calendar-feed-with-tbd > div\.calendar-feed-col-list \{[^}]*margin-top: calc\(-1 \* var\(--calendar-view-bar-height, 0px\)\);/
  );
  assert.match(
    globals,
    /html\.calendar-fit-viewport body:has\(\.calendar-feed-col-list\) main \.release-date-scroll \{[^}]*padding-top: var\(--calendar-view-bar-height, 0px\);/
  );

  // The bar masks the cards passing behind it with the page background per theme.
  assert.match(
    globals,
    /html\.calendar-fit-viewport body:has\(\.calendar-feed-col-list\) main \.calendar-view-bar \{[^}]*background: #f4f4f5;/
  );
  assert.match(
    globals,
    /html\.calendar-fit-viewport\.dark body:has\(\.calendar-feed-col-list\) main \.calendar-view-bar \{[^}]*background: #0a0a0a;/
  );
  assert.match(
    globals,
    /html\.calendar-fit-viewport\.light\.light-experimental body:has\(\.calendar-feed-col-list\) main \.calendar-view-bar \{[^}]*background: var\(--background\);/
  );
});