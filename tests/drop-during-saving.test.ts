import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const dropZoneSource = read("components/DayDropZone.tsx");
const gameCardSource = read("components/GameCard.tsx");

test("H-01 closed: a drop during an in-flight save registers the drop intent", () => {
  const markIndex = dropZoneSource.indexOf("markDropHandled(game.appid);");
  assert.ok(markIndex >= 0, "markDropHandled call not found in DayDropZone");
  // No early return gated on `saving` may swallow a drop: GameCard's onDragEnd
  // deletes the manual card when consumeDropHandled is false.
  const savingGuard = /if \([^)]*\bsaving\b[^)]*\)\s*return;/.exec(dropZoneSource);
  assert.ok(
    !savingGuard,
    "H-01: a `saving` early return can swallow a drop and dragend deletes the manual card"
  );
});

test("H-01 patch keeps the drop side effects intact", () => {
  // The saving flag now drives only the visual state.
  assert.ok(dropZoneSource.includes('saving ? "is-drop-saving" : ""'));
  assert.ok(dropZoneSource.includes("setSaving(true);"));
  assert.ok(dropZoneSource.includes("if (mountedRef.current) setSaving(false);"));
  // The POST and the self-cell no-op ordering are unchanged.
  assert.ok(dropZoneSource.includes('fetch("/api/release-date"'));
  const guard = "if (game.releaseDate === iso) return;";
  const markIndex = dropZoneSource.indexOf("markDropHandled(game.appid);");
  assert.ok(markIndex < dropZoneSource.indexOf(guard));
  assert.ok(dropZoneSource.indexOf(guard) < dropZoneSource.indexOf('fetch("/api/release-date"'));
  // GameCard still removes on drag-out only when no drop zone took the card.
  assert.ok(gameCardSource.includes("consumeDropHandled(appid)"));
  assert.ok(gameCardSource.includes('game.dateSource !== "manual"'));
});