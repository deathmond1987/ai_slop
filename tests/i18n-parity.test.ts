import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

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

function componentSources(dir: string): { file: string; source: string }[] {
  const out: { file: string; source: string }[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...componentSources(full));
    } else if (entry.name.endsWith(".tsx")) {
      out.push({ file: entry.name, source: readFileSync(full, "utf8") });
    }
  }
  return out;
}

test("every modal.* key used in components exists in both dictionaries", () => {
  const en = readDict("en");
  const ru = readDict("ru");
  const dir = fileURLToPath(new URL("../components", import.meta.url));
  const used = new Map<string, string>();
  for (const { file, source } of componentSources(dir)) {
    for (const match of source.matchAll(/\bt\("(modal\.[\w.]+)"\)/g)) {
      const key = match[1];
      if (key) used.set(key, file);
    }
  }
  assert.ok(used.size > 0, "no modal.* keys found — the scan pattern is broken");
  for (const [key, file] of used) {
    assert.equal(typeof en[key], "string", `${file} uses a key missing from en.json: ${key}`);
    assert.equal(typeof ru[key], "string", `${file} uses a key missing from ru.json: ${key}`);
  }
});

test("the release-date save failure uses its own key, not the blacklist one", () => {
  const gameModal = readFileSync(
    new URL("../components/GameModal.tsx", import.meta.url),
    "utf8"
  );
  assert.ok(
    gameModal.includes('dateState === "failed" ? t("modal.dateSaveFailed")'),
    "the date save button must show a date-specific failure message"
  );
  assert.ok(
    !gameModal.includes('dateState === "failed" ? t("modal.blacklistFailed")'),
    "the date save button must not borrow the blacklist failure message"
  );
});

function productionSources(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...productionSources(full));
    } else if (/\.tsx?$/.test(entry.name)) {
      out.push(readFileSync(full, "utf8"));
    }
  }
  return out;
}

test("no dictionary key is dead in production code", () => {
  const en = readDict("en");
  const all = ["components", "app", "lib"]
    .flatMap((dir) =>
      productionSources(fileURLToPath(new URL(`../${dir}`, import.meta.url)))
    )
    .join("\n");
  const dynamicPrefixes = new Set<string>();
  for (const match of all.matchAll(/`([A-Za-z][\w.]*?)\$\{/g)) {
    const prefix = match[1];
    if (prefix) dynamicPrefixes.add(prefix);
  }
  const dead = Object.keys(en).filter(
    (key) =>
      !all.includes(`"${key}"`) &&
      ![...dynamicPrefixes].some((prefix) => key.startsWith(prefix))
  );
  assert.deepEqual(dead, [], `dead i18n keys: ${dead.join(", ")}`);
});