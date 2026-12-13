import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const dropZoneSource = read("components/DayDropZone.tsx");
const dayDropSaveSource = read("components/day-drop-save.ts");
const gameCardSource = read("components/GameCard.tsx");

test("the drag payload carries the card's current release date", () => {
  assert.ok(dayDropSaveSource.includes("releaseDate?: string;"));
  assert.ok(gameCardSource.includes("releaseDate: game.releaseDate,"));
});

test("dropping a card onto its own cell is a no-op", () => {
  const guard = "if (game.releaseDate === iso) return;";
  assert.ok(dropZoneSource.includes(guard));
  // The guard runs after markDropHandled so dragend never treats the no-op
  // drop as a drag-out removal.
  assert.ok(
    dropZoneSource.indexOf("markDropHandled(game.appid);") < dropZoneSource.indexOf(guard)
  );
  // And before any save request, so no manual entry is created; since L-09 the
  // request itself lives in the extracted day-drop-save helper.
  assert.ok(dayDropSaveSource.includes('fetch("/api/release-date"'));
  assert.ok(
    dropZoneSource.indexOf(guard) < dropZoneSource.indexOf("postDroppedReleaseDate(game, iso)")
  );
});