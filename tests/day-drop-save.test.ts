import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { postDroppedReleaseDate } = await import("../components/day-drop-save.ts");

const GAME = { appid: 123, name: "Game" };
const ISO = "2026-09-01";

async function withFetchStub(
  stub: (url: string, init: RequestInit) => Promise<Response>,
  fn: () => Promise<boolean>
): Promise<boolean> {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = ((url: string, init: RequestInit) =>
    stub(url, init)) as unknown as typeof fetch;
  try {
    return await fn();
  } finally {
    globalThis.fetch = originalFetch;
  }
}

test("L-09: postDroppedReleaseDate posts the payload and reports success", async () => {
  let seenUrl = "";
  let seenInit: RequestInit | undefined;
  const ok = await withFetchStub(
    (url, init) => {
      seenUrl = url;
      seenInit = init;
      return Promise.resolve(new Response(null, { status: 200 }));
    },
    () => postDroppedReleaseDate(GAME, ISO)
  );
  assert.equal(ok, true);
  assert.equal(seenUrl, "/api/release-date");
  assert.equal(seenInit?.method, "POST");
  assert.deepEqual(JSON.parse(String(seenInit?.body ?? "")), { ...GAME, releaseDate: ISO });
});

test("L-09: postDroppedReleaseDate reports failure on a non-ok response", async () => {
  const ok = await withFetchStub(
    () => Promise.resolve(new Response(null, { status: 401 })),
    () => postDroppedReleaseDate(GAME, ISO)
  );
  assert.equal(ok, false);
});

test("L-09: postDroppedReleaseDate reports failure on a network error instead of rejecting", async () => {
  const ok = await withFetchStub(
    () => Promise.reject(new Error("offline")),
    () => postDroppedReleaseDate(GAME, ISO)
  );
  assert.equal(ok, false);
});

test("L-09: DayDropZone surfaces save failures and refreshes only on success", () => {
  const source = readFileSync(new URL("../components/DayDropZone.tsx", import.meta.url), "utf8");
  assert.ok(
    source.includes("postDroppedReleaseDate("),
    "the drop must go through the extracted helper"
  );
  assert.ok(
    !source.includes('fetch("/api/release-date"'),
    "the raw fetch must live in the helper"
  );
  assert.ok(source.includes('role="alert"'), "a failure must be announced to assistive tech");
  assert.ok(
    source.includes("calendar.dropFailed"),
    "the failure message must come from the dictionary"
  );
  assert.match(
    source,
    /if \(ok\) \{\s*router\.refresh\(\);/,
    "refresh must stay on the success branch only"
  );
  const grid = readFileSync(new URL("../components/CalendarGrid.tsx", import.meta.url), "utf8");
  assert.match(grid, /<DayDropZone[\s\S]{0,240}lang=\{lang\}/, "CalendarGrid must pass lang");
});

test("L-09: the drop-failed message exists in both dictionaries", () => {
  for (const file of ["en.json", "ru.json"]) {
    const dict = JSON.parse(
      readFileSync(new URL(`../i18n/${file}`, import.meta.url), "utf8")
    ) as Record<string, string>;
    assert.equal(typeof dict["calendar.dropFailed"], "string", `${file} lacks the key`);
    assert.ok((dict["calendar.dropFailed"] ?? "").length > 0, `${file} has an empty value`);
  }
});