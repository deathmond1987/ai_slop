import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const source = read("components/ModalOverlay.tsx");

test("L-10: the focus trap skips disabled controls", () => {
  const selector = /FOCUSABLE_SELECTOR = '([^']+)'/.exec(source);
  assert.ok(selector, "FOCUSABLE_SELECTOR not found");
  assert.ok(
    selector[1].includes("button:not([disabled])"),
    `the selector must exclude disabled buttons: ${selector[1]}`
  );
});

test("L-10: Escape is ignored while an IME composition is active", () => {
  assert.match(
    source,
    /if \(e\.isComposing\) return;/,
    "the keydown handler must bail out during IME composition"
  );
  const composingIndex = source.indexOf("e.isComposing");
  const escapeIndex = source.indexOf('e.key === "Escape"');
  assert.ok(composingIndex >= 0, "the isComposing guard is missing");
  assert.ok(escapeIndex >= 0, "the Escape branch is missing");
  assert.ok(
    composingIndex < escapeIndex,
    "the isComposing guard must run before the Escape/close branch"
  );
});
test("N-22: Tab from the dialog container itself is intercepted into the trap", () => {
  assert.match(
    source,
    /if \(active === dialog\) \{\s*e\.preventDefault\(\);\s*\(e\.shiftKey \? last : first\)\.focus\(\);\s*return;\s*\}/,
    "focus on the dialog container must wrap into first/last instead of leaking"
  );
});
