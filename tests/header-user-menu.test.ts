import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const headerSource = readFileSync(new URL("../components/Header.tsx", import.meta.url), "utf8");
const menuSource = readFileSync(
  new URL("../components/HeaderUserMenu.tsx", import.meta.url),
  "utf8"
);
const globalsCssSource = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");

test("header nickname opens a popup with the sign-out action", () => {
  assert.ok(headerSource.includes("<HeaderUserMenu"));
  assert.ok(!headerSource.includes("/auth/logout"));
  assert.ok(menuSource.includes('"use client"'));
  assert.ok(menuSource.includes('action="/auth/logout"'));
  assert.ok(menuSource.includes('method="post"'));
  assert.ok(menuSource.includes("useDismiss"));
  assert.ok(menuSource.includes('role="dialog"'));
  assert.ok(menuSource.includes('aria-haspopup="dialog"'));
  assert.ok(menuSource.includes("text-red-600"));
  assert.ok(globalsCssSource.includes(".header-user-popover"));
});