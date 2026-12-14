import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

function assertEscapeGuardedAfterComposing(source: string, label: string) {
  const composingIndex = source.indexOf("isComposing");
  const escapeIndex = source.indexOf('"Escape"');
  assert.ok(composingIndex >= 0, `${label}: the isComposing guard is missing`);
  assert.ok(escapeIndex >= 0, `${label}: the Escape branch is missing`);
  assert.ok(
    composingIndex < escapeIndex,
    `${label}: the isComposing guard must run before the Escape branch`
  );
}

test("N-21: the popover dismiss hook ignores Escape during IME composition", () => {
  const source = read("components/use-dismiss.ts");
  assert.match(source, /if \(event\.isComposing\) return;/);
  assertEscapeGuardedAfterComposing(source, "use-dismiss.ts");
});

test("N-21: the history search ignores Escape during IME composition", () => {
  const source = read("components/HistoryView.tsx");
  assert.match(source, /if \(e\.nativeEvent\.isComposing\) return;/);
  assertEscapeGuardedAfterComposing(source, "HistoryView.tsx");
});