import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const gameCard = read("components/GameCard.tsx");
const dragState = read("components/drag-drop-state.ts");

test("M-01: a cancelled drag (Esc) must not clear the manual card's release date", () => {
  // When the user presses Esc mid-drag the browser fires `dragcancel`, then
  // `dragend`. Without a cancel marker the dragend handler below falls into
  // `consumeDropHandled(appid) === false` and calls clearReleaseDate() — an
  // aborted gesture silently deletes the card. The handler must consult a
  // dragcancel marker before clearing.
  const dragEnd = /onDragEnd:\s*\(\)\s*=>\s*\{([\s\S]*?)\n\s{8}\},/.exec(gameCard);
  assert.ok(dragEnd, "onDragEnd handler not found in GameCard.tsx");
  const start = gameCard.indexOf("onDragStart:");
  const cancel = gameCard.indexOf("onDragCancel");
  assert.ok(
    cancel >= 0,
    "M-01: GameCard must handle onDragCancel so an Esc-cancelled drag is a no-op"
  );
  assert.ok(
    cancel > start,
    "M-01: onDragCancel must appear after onDragStart in the drag props object"
  );
  const endBody = dragEnd[1];
  assert.ok(
    /consumeDropHandled|dropHandled|dragCancelled|cancelled/i.test(endBody),
    "M-01: onDragEnd must consult the cancel marker before clearing the release date"
  );
});

test("M-01: side effects — drag-out removal and marker hygiene are intact", () => {
  // The cancel marker must not disable the intentional drag-out removal for
  // mouse users, and a new drag must clear a stale cancel mark.
  const dragEnd = /onDragEnd:\s*\(\)\s*=>\s*\{([\s\S]*?)\n\s{8}\},/.exec(gameCard);
  assert.ok(dragEnd, "onDragEnd handler not found in GameCard.tsx");
  assert.ok(dragEnd[1].includes("clearReleaseDate()"), "drag-out removal must remain");
  assert.ok(
    dragEnd[1].includes("consumeDropHandled(appid)"),
    "drop-consumption check must remain"
  );
  assert.ok(gameCard.includes("resetDropHandled();"), "drag start must still reset markers");
  assert.ok(/export function markDragCancelled\(/.test(dragState));
  assert.ok(/export function consumeDragCancelled\(/.test(dragState));
  const reset = /export function resetDropHandled\(\): void \{([\s\S]*?)\}/.exec(dragState);
  assert.ok(reset, "resetDropHandled not found in drag-drop-state.ts");
  assert.ok(
    /dragCancelledAppid = null/.test(reset[1]),
    "reset must clear the cancel marker too, or a stale cancel would block the next drag-out removal"
  );
});