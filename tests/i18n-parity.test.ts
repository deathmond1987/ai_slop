import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

function readDict(lang: "en" | "ru"): Record<string, string> {
  return JSON.parse(
    readFileSync(new URL(`../i18n/${lang}.json`, import.meta.url), "utf8")
  ) as Record<string, string>;
}

function templateParams(value: string): string[] {
  return [...value.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
}

test("en and ru dictionaries have identical key sets", () => {
  const en = readDict("en");
  const ru = readDict("ru");
  assert.ok(Object.keys(en).length >= 200);
  assert.deepEqual(
    Object.keys(en).filter((key) => !(key in ru)),
    []
  );
  assert.deepEqual(
    Object.keys(ru).filter((key) => !(key in en)),
    []
  );
});

test("every dictionary entry is a non-empty string with matching template params", () => {
  const en = readDict("en");
  const ru = readDict("ru");
  for (const [key, value] of Object.entries(en)) {
    assert.equal(typeof value, "string", `en missing ${key}`);
    assert.ok(value.trim().length > 0, `en empty ${key}`);
    assert.equal(typeof ru[key], "string", `ru missing ${key}`);
    assert.ok(String(ru[key]).trim().length > 0, `ru empty ${key}`);
    assert.deepEqual(
      templateParams(value),
      templateParams(ru[key]),
      `template params differ for ${key}`
    );
  }
});