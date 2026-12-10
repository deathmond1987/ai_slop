import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("spinner is a shared primitive used by all consumers", () => {
  const spinner = read("../components/Spinner.tsx");
  assert.ok(
    spinner.includes("animate-spin rounded-full border-2 border-current border-t-transparent")
  );
  for (const file of [
    "../components/PendingSubmitButton.tsx",
    "../components/CalendarSidePanel.tsx",
    "../components/WishlistPriceCounter.tsx",
  ]) {
    const source = read(file);
    assert.ok(source.includes("<Spinner"), file);
    assert.ok(!source.includes("animate-spin"), file);
  }
});

test("skeleton block is defined once and imported", () => {
  const block = read("../components/SkeletonBlock.tsx");
  assert.ok(block.includes("animate-pulse rounded bg-zinc-200 dark:bg-zinc-800"));
  for (const file of [
    "../components/CalendarFeedSkeleton.tsx",
    "../components/CalendarPageSkeleton.tsx",
  ]) {
    const source = read(file);
    assert.ok(source.includes('import { SkeletonBlock } from "./SkeletonBlock"'), file);
    assert.ok(!source.includes("function SkeletonBlock"), file);
  }
});

test("button class triplets come from shared constants", () => {
  const classes = read("../components/ui-classes.ts");
  assert.ok(classes.includes("export const borderedButtonClass"));
  assert.ok(classes.includes("export const borderedButtonActiveClass"));
  assert.ok(classes.includes("border-blue-500 bg-blue-600"));
  for (const file of [
    "../components/CalendarSidePanel.tsx",
    "../components/CalendarViewToggle.tsx",
    "../components/CalendarSubscriptionMenu.tsx",
  ]) {
    const source = read(file);
    assert.ok(!source.includes("border-blue-500 bg-blue-600"), file);
  }
  assert.ok(
    read("../components/CalendarSubscriptionMenu.tsx").includes(
      "const borderedLink = borderedButtonClass"
    )
  );
});

test("popovers share the useDismiss hook", () => {
  const hook = read("../components/use-dismiss.ts");
  assert.ok(hook.includes('event.key === "Escape"'));
  assert.ok(hook.includes("target.closest(ignoreSelector)"));
  assert.ok(hook.includes('document.addEventListener("mousedown"'));
  for (const [file, selector] of [
    ["../components/CalendarSubscriptionPopover.tsx", "[data-subscription-trigger-group]"],
    ["../components/CalendarBridgeStatusPopover.tsx", "[data-bridge-status-toggle]"],
  ] as const) {
    const source = read(file);
    assert.ok(source.includes("useDismiss(panelRef, onClose,"), file);
    assert.ok(source.includes(selector), file);
    assert.ok(!source.includes("document.addEventListener"), file);
  }
});

test("submit buttons are unified into PendingSubmitButton", () => {
  assert.ok(!existsSync(new URL("../components/BridgeDeploySubmitButton.tsx", import.meta.url)));
  const pending = read("../components/PendingSubmitButton.tsx");
  assert.ok(pending.includes("pendingLabel"));
  assert.ok(pending.includes("useFormStatus"));
  const deployForm = read("../components/BridgeDeployForm.tsx");
  assert.ok(deployForm.includes("<PendingSubmitButton"));
  assert.ok(deployForm.includes("pendingLabel={labels.pending}"));
  assert.ok(deployForm.includes("disabled:opacity-60"));
});

test("calendar form-data helpers live in display-mode-core", () => {
  const core = read("../lib/display-mode-core.ts");
  assert.ok(core.includes("export function monthFromFormData"));
  assert.ok(core.includes("export function viewFromFormData"));
  assert.ok(read("../lib/display-mode.ts").includes("monthFromFormData"));
  for (const file of ["../app/actions/bridge.ts", "../app/actions/calendar-feed.ts"]) {
    const source = read(file);
    assert.ok(
      source.includes('import { monthFromFormData, viewFromFormData } from "@/lib/display-mode"'),
      file
    );
    assert.ok(!source.includes("function monthFromFormData"), file);
    assert.ok(!source.includes("function viewFromFormData"), file);
  }
});

test("month-year labels use the shared formatter", () => {
  assert.ok(read("../lib/i18n-core.ts").includes("export function formatMonthYear"));
  assert.ok(read("../lib/i18n.ts").includes("formatMonthYear"));
  for (const file of [
    "../components/CalendarFeed.tsx",
    "../components/MonthNav.tsx",
    "../components/HistoryView.tsx",
  ]) {
    const source = read(file);
    assert.ok(source.includes("formatMonthYear"), file);
    assert.ok(!source.includes("function monthLabel"), file);
  }
});

test("ModalOverlay locks body scroll and modal shells have no dead keyup handler", () => {
  const overlay = read("../components/ModalOverlay.tsx");
  assert.ok(overlay.includes('document.body.style.overflow = "hidden"'));
  assert.ok(overlay.includes("document.body.style.overflow = previousOverflow"));
  const shell = read("../components/ModalShell.tsx");
  assert.ok(!shell.includes("onKeyUp"));
  assert.ok(shell.includes('from "./ModalOverlay"'));
});

test("blacklist select-all reflects partial selection", () => {
  const source = read("../components/EarlyAccessBlacklistButton.tsx");
  assert.ok(source.includes("selectAllRef"));
  assert.ok(source.includes("el.indeterminate = someSelected"));
  assert.ok(source.includes("<input ref={selectAllRef}"));
});