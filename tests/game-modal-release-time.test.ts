import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const modalSource = read("components/GameModal.tsx");
const gameCardSource = read("components/GameCard.tsx");
const hookSource = read("components/use-set-release-date.ts");
const panelSource = read("components/CalendarSidePanel.tsx");
const en = JSON.parse(read("i18n/en.json")) as Record<string, string>;
const ru = JSON.parse(read("i18n/ru.json")) as Record<string, string>;

test("GameModal offers a wall-clock time input next to the date", () => {
  assert.ok(modalSource.includes('type="time"'));
  assert.ok(modalSource.includes('t("modal.releaseTimeLabel")'));
  assert.ok(modalSource.includes("setTimeValue(e.target.value)"));
  assert.ok(modalSource.includes("onSetReleaseDate(game, dateValue, timeValue)"));
});

test("GameModal prefills the time from the stored entry or the Steam timestamp", () => {
  assert.ok(modalSource.includes("game.releaseTime ??"));
  assert.ok(modalSource.includes("localTimeFromTs(game.releaseTs, tz ?? null)"));
  assert.ok(modalSource.includes("tz?: TzSpec | null;"));
});

test("GameCard gives every card the shared setter and passes its tz to the modal", () => {
  assert.ok(gameCardSource.includes('from "./use-set-release-date"'));
  assert.ok(gameCardSource.includes("onSetReleaseDate ?? sharedSetReleaseDate"));
  const modalBlock = gameCardSource.slice(
    gameCardSource.indexOf("<GameModal"),
    gameCardSource.indexOf("/>", gameCardSource.indexOf("<GameModal"))
  );
  assert.ok(modalBlock.includes("tz={tz}"));
  assert.ok(modalBlock.includes("onSetReleaseDate={setReleaseDate}"));
  // Drag behaviour stays driven by the explicit props, not the fallback.
  assert.ok(gameCardSource.includes("Boolean(onSetReleaseDate || removableFromCalendar)"));
});

test("the shared hook posts the time with keep/clear semantics and refreshes", () => {
  assert.ok(hookSource.includes('fetch("/api/release-date"'));
  assert.ok(hookSource.includes('method: "POST"'));
  assert.ok(hookSource.includes("if (time !== undefined) body.releaseTime = time;"));
  assert.ok(hookSource.includes("router.refresh()"));
});

test("the early access side panel reuses the shared setter", () => {
  assert.ok(panelSource.includes('from "./use-set-release-date"'));
  assert.ok(panelSource.includes("useSetReleaseDate()"));
  assert.ok(panelSource.includes("onSetReleaseDate={setReleaseDate}"));
  assert.ok(!panelSource.includes('fetch("/api/release-date"'));
});

test("release time label exists in both languages", () => {
  assert.equal(en["modal.releaseTimeLabel"], "Release time");
  assert.ok(ru["modal.releaseTimeLabel"]);
});