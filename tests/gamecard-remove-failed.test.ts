import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const gameCardSource = read("components/GameCard.tsx");
const hookSource = read("components/use-remove-release-date.ts");

test("N-20: a failed DELETE surfaces an inline error on the card", () => {
  assert.match(hookSource, /const \[removeFailed, setRemoveFailed\] = useState\(false\);/);
  assert.ok(
    hookSource.includes("setRemoveFailed(true);"),
    "a non-ok DELETE must set the failure state"
  );
  assert.match(
    hookSource,
    /catch \{\s*setRemoveFailed\(true\);\s*\}/,
    "a thrown DELETE must set the failure state too"
  );
  assert.ok(gameCardSource.includes('role="alert"'), "the failure must be announced to assistive tech");
  assert.ok(
    gameCardSource.includes("calendar.removeFailed"),
    "the failure message must come from the dictionary"
  );
});

test("N-20: the failure resets on retry and refresh stays on the success branch only", () => {
  assert.match(
    hookSource,
    /if \(response\.ok\) \{\s*router\.refresh\(\);\s*\} else \{\s*setRemoveFailed\(true\);\s*\}/,
    "refresh must stay on the success branch only"
  );
  const attempt = hookSource.slice(
    hookSource.indexOf("const clearReleaseDate"),
    hookSource.indexOf("return {")
  );
  assert.ok(attempt.includes("setRemoveFailed(false);"), "a retry must clear the stale error");
});

test("N-20: the card consumes the removal hook and the message exists in both dictionaries", () => {
  assert.ok(
    gameCardSource.includes("useRemoveReleaseDate(game.appid)"),
    "the card must delegate the DELETE flow to the hook"
  );
  for (const file of ["en.json", "ru.json"]) {
    const dict = JSON.parse(
      readFileSync(new URL(`../i18n/${file}`, import.meta.url), "utf8")
    ) as Record<string, string>;
    assert.equal(typeof dict["calendar.removeFailed"], "string", `${file} lacks the key`);
    assert.ok((dict["calendar.removeFailed"] ?? "").length > 0, `${file} has an empty value`);
  }
});