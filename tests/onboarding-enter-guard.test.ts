import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const guardSource = readFileSync(
  new URL("../components/OnboardingEnterGuard.tsx", import.meta.url),
  "utf8"
);
const rootPageSource = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");

test("onboarding enter guard routes Enter to the focused card's primary button", () => {
  assert.ok(guardSource.includes('"use client";'));
  assert.ok(guardSource.includes('closest("form")'));
  assert.ok(guardSource.includes('event.key !== "Enter"'));
  assert.ok(guardSource.includes("event.isComposing"));
  assert.ok(guardSource.includes("target instanceof HTMLButtonElement"));
  assert.ok(guardSource.includes("target instanceof HTMLTextAreaElement"));
  assert.ok(guardSource.includes('closest("[data-onboarding-card]")'));
  assert.ok(guardSource.includes("[data-onboarding-primary]"));
  assert.ok(guardSource.includes("event.preventDefault();"));
  assert.ok(guardSource.includes("primary.click();"));
  assert.ok(guardSource.includes('form.addEventListener("keydown", onKeyDown);'));
  assert.ok(guardSource.includes('form.removeEventListener("keydown", onKeyDown);'));
});

test("onboarding page keeps one form and marks every card and primary button", () => {
  assert.ok(
    rootPageSource.includes(
      'import { OnboardingEnterGuard } from "@/components/OnboardingEnterGuard";'
    )
  );
  assert.ok(rootPageSource.includes("<OnboardingEnterGuard />"));
  assert.equal((rootPageSource.match(/<form\b/g) ?? []).length, 1);
  assert.equal((rootPageSource.match(/data-onboarding-card/g) ?? []).length, 6);
  assert.equal((rootPageSource.match(/data-onboarding-primary/g) ?? []).length, 6);
  assert.ok(rootPageSource.includes('className="onboarding-account-card" data-onboarding-card'));
});