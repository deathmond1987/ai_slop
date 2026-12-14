import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("N-23: sideFromFormData normalizes the submitted side", async () => {
  const { sideFromFormData } = await import("../lib/display-mode-core.ts");
  const early = new FormData();
  early.set("side", "early-access");
  assert.equal(sideFromFormData(early), "early-access");
  const alt = new FormData();
  alt.set("side", "ea");
  assert.equal(sideFromFormData(alt), "early-access");
  assert.equal(sideFromFormData(new FormData()), undefined);
});

test("N-23: the subscription back path keeps the side param", () => {
  const menu = read("components/CalendarSubscriptionMenu.tsx");
  assert.match(menu, /calendarBackPath = `\/calendar\?month=[^`]*&side=/);
});

test("N-23: the feed and bridge forms submit the side", () => {
  for (const file of [
    "components/SubscriptionLinks.tsx",
    "components/BridgeDeployForm.tsx",
    "components/BridgeActionsForms.tsx",
  ]) {
    const source = read(file);
    assert.match(source, /name="side"/, `${file} must submit the side`);
  }
});

test("N-23: the action redirects keep the side param", () => {
  for (const file of ["app/actions/calendar-feed.ts", "app/actions/bridge.ts"]) {
    const source = read(file);
    assert.match(source, /sideFromFormData\(formData\)/, `${file} must read the side`);
    assert.match(source, /params\.set\("side", side\)/, `${file} must forward the side`);
  }
});

test("N-23: the calendar page passes the side to the subscription menu", () => {
  const page = read("app/calendar/page.tsx");
  const call = page.slice(page.indexOf("<CalendarSubscriptionMenu"));
  assert.ok(call.length > 0, "the menu call site is missing");
  assert.match(call.slice(0, call.indexOf("/>")), /\sside=\{side\}/);
});