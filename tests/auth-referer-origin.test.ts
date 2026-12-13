import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";

register(new URL("./ts-extension-resolver.mjs", import.meta.url).href, import.meta.url);

const { safeBackUrl } = await import("../lib/safe-back-url.ts");

const read = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const ROUTES = [
  "app/auth/lang/route.ts",
  "app/auth/tz-offset/route.ts",
  "app/auth/calendar-bg/route.ts",
  "app/auth/calendar-card-scale/route.ts",
];

test("M-03: the auth preference routes must not redirect to an unvalidated referer", () => {
  // A POST from a page whose Referer the attacker controls turns these POST
  // endpoints into open redirects. The repo already has the safe pattern:
  // safeBackUrl in app/theme/route.ts compares target.origin with the
  // expected origin and refuses mismatches.
  for (const route of ROUTES) {
    const source = read(route);
    assert.ok(
      !source.includes("NextResponse.redirect(referer)"),
      `M-03: ${route} redirects to the raw referer without an origin check`
    );
    assert.ok(
      /safeBackUrl|\.origin\s*!==|\.origin\s*===/.test(source),
      `M-03: ${route} must validate the referer origin (safeBackUrl or an origin comparison)`
    );
  }
});

test("M-03: side effect — the same-origin fallback redirect stays", () => {
  // Without a usable referer each route must keep falling back to the
  // external origin root, not start dropping users on a bare 200/404.
  for (const route of ROUTES) {
    const source = read(route);
    assert.ok(
      source.includes("getExternalOrigin(req)"),
      `M-03: ${route} must keep the getExternalOrigin fallback redirect`
    );
  }
});

test("M-03: safeBackUrl keeps same-origin referers and rejects everything else", () => {
  assert.equal(
    safeBackUrl("https://app.example/calendar?month=1", "https://app.example"),
    "https://app.example/calendar?month=1"
  );
  assert.equal(
    safeBackUrl("https://app.example/page#frag", "https://app.example"),
    "https://app.example/page"
  );
  assert.equal(safeBackUrl("https://evil.example/", "https://app.example"), null);
  assert.equal(safeBackUrl("https://app.example.evil.example/", "https://app.example"), null);
  assert.equal(safeBackUrl("https://app.example:8443/x", "https://app.example"), null);
  assert.equal(safeBackUrl("not-a-url", "https://app.example"), null);
  assert.equal(safeBackUrl(null, "https://app.example"), null);
  assert.equal(safeBackUrl("https://app.example/theme", "https://app.example", "/theme"), null);
  assert.equal(
    safeBackUrl("https://app.example/settings", "https://app.example", "/auth/lang"),
    "https://app.example/settings"
  );
});