import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const viewportMetricsSource = read("components/ViewportMetrics.tsx");
const fitBlockSource = read("components/FitBlock.tsx");

test("ViewportMetrics publishes layout metrics as CSS variables", () => {
  assert.ok(viewportMetricsSource.includes('"use client";'));
  for (const variable of [
    "--layout-header-height",
    "--layout-footer-height",
    "--main-bottom-padding",
    "--main-top-padding",
    "--fit-bottom-offset",
    "--calendar-view-bar-height",
  ]) {
    assert.ok(viewportMetricsSource.includes(`root.style.setProperty("${variable}"`));
  }
  assert.ok(viewportMetricsSource.includes("Math.ceil"));
  assert.ok(
    viewportMetricsSource.includes('root.classList.toggle("calendar-fit-viewport"')
  );
  assert.ok(
    viewportMetricsSource.includes('document.querySelector(".calendar-feed-with-tbd")')
  );
  assert.ok(viewportMetricsSource.includes("return null;"));
});

test("ViewportMetrics observers and timeouts stay scoped and are cleaned up", () => {
  assert.ok(viewportMetricsSource.includes("window.setTimeout(update, 100)"));
  assert.ok(viewportMetricsSource.includes("window.setTimeout(update, 500)"));
  assert.ok(viewportMetricsSource.includes("window.clearTimeout(timeout)"));
  assert.ok(viewportMetricsSource.includes("resizeObserver.observe(document.documentElement);"));
  assert.ok(viewportMetricsSource.includes("resizeObserver.observe(document.body);"));
  assert.ok(viewportMetricsSource.includes("resizeObserver.observe(main);"));
  assert.ok(
    viewportMetricsSource.includes(
      "mutationObserver.observe(header, { childList: true, subtree: true });"
    )
  );
  assert.ok(viewportMetricsSource.includes("mutationObserver.observe(main, { childList: true });"));
  assert.ok(!viewportMetricsSource.includes("mutationObserver.observe(document.body"));
  assert.ok(!viewportMetricsSource.includes('addEventListener("resize"'));
  assert.ok(!viewportMetricsSource.includes("useState"));
});

test("FitBlock keeps DOM-only height with rAF-throttled measurements", () => {
  assert.ok(fitBlockSource.includes("useRef<HTMLDivElement>(null)"));
  assert.ok(!fitBlockSource.includes("useState"));
  assert.ok(!fitBlockSource.includes("style={{"));
  assert.ok(fitBlockSource.includes('removeProperty("height");'));
  assert.ok(fitBlockSource.includes("el.style.height ="));
  assert.ok(fitBlockSource.includes("let frame = 0;"));
  assert.ok(fitBlockSource.includes("window.requestAnimationFrame"));
  assert.ok(fitBlockSource.includes("window.cancelAnimationFrame(frame)"));
  assert.ok(fitBlockSource.includes("measure();"));
  assert.ok(fitBlockSource.includes("window.clearTimeout(timeout)"));
  assert.ok(fitBlockSource.includes('data-fit-block="true"'));
  assert.ok(fitBlockSource.includes("}, [rows, bottomGap, maxHeightVar]);"));
});