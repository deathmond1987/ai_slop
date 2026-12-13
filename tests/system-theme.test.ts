import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { readFileSync } from "node:fs";

register(new URL("./ts-extension-resolver.mjs", import.meta.url).href, import.meta.url);

const {
  applySystemThemeClasses,
  watchSystemTheme,
} = await import("../lib/system-theme.ts");

type ChangeListener = (event: { matches: boolean }) => void;

function fakeQuery() {
  const listeners: ChangeListener[] = [];
  return {
    matches: false,
    listeners,
    addEventListener(_type: string, listener: ChangeListener) {
      listeners.push(listener);
    },
    removeEventListener(_type: string, listener: ChangeListener) {
      const index = listeners.indexOf(listener);
      if (index >= 0) listeners.splice(index, 1);
    },
    fire(matches: boolean) {
      for (const listener of [...listeners]) listener({ matches });
    },
  };
}

function legacyFakeQuery() {
  let listener: ChangeListener | null = null;
  return {
    matches: false,
    addListener(fn: ChangeListener) {
      listener = fn;
    },
    removeListener(fn: ChangeListener) {
      if (listener === fn) listener = null;
    },
    fire(matches: boolean) {
      listener?.({ matches });
    },
    active() {
      return listener !== null;
    },
  };
}

function fakeElement(initial: string[] = []) {
  const classes = new Set(initial);
  return {
    classes,
    element: {
      classList: {
        add: (name: string) => classes.add(name),
        remove: (name: string) => classes.delete(name),
        contains: (name: string) => classes.has(name),
      },
    },
  };
}

test("M-07: system theme follows the OS into dark", () => {
  const { element, classes } = fakeElement(["theme-system"]);
  applySystemThemeClasses(element, "system", true);
  assert.ok(classes.has("theme-system"));
  assert.ok(classes.has("dark"));
  assert.ok(!classes.has("light"));
});

test("M-07: system theme leaves dark when the OS goes light", () => {
  const { element, classes } = fakeElement(["theme-system", "dark"]);
  applySystemThemeClasses(element, "system", false);
  assert.ok(classes.has("theme-system"));
  assert.ok(!classes.has("dark"));
});

test("M-07: explicit themes are never overridden by OS changes", () => {
  const cases: Array<[string, string[]]> = [
    ["dark", ["dark"]],
    ["light", ["light"]],
    ["lightExperimental", ["light", "light-experimental"]],
  ];
  for (const [preference, initial] of cases) {
    const { element, classes } = fakeElement(initial);
    applySystemThemeClasses(element, preference, true);
    assert.deepEqual(
      [...classes].sort(),
      [...initial].sort(),
      `${preference} classes must stay untouched`,
    );
  }
});

test("M-07: watchSystemTheme forwards changes and stops after unsubscribe", () => {
  const query = fakeQuery();
  const seen: boolean[] = [];
  const unsubscribe = watchSystemTheme(query, (prefersDark) => seen.push(prefersDark));
  assert.equal(query.listeners.length, 1);
  query.fire(true);
  query.fire(false);
  assert.deepEqual(seen, [true, false]);
  unsubscribe();
  assert.equal(query.listeners.length, 0);
  query.fire(true);
  assert.deepEqual(seen, [true, false]);
});

test("M-07: watchSystemTheme supports the legacy addListener API", () => {
  const query = legacyFakeQuery();
  const seen: boolean[] = [];
  const unsubscribe = watchSystemTheme(query, (prefersDark) => seen.push(prefersDark));
  assert.ok(query.active());
  query.fire(true);
  assert.deepEqual(seen, [true]);
  unsubscribe();
  assert.ok(!query.active());
  query.fire(false);
  assert.deepEqual(seen, [true]);
});

test("M-07: root layout renders SystemThemeSync", () => {
  const layout = readFileSync(new URL("../app/layout.tsx", import.meta.url), "utf8");
  assert.match(layout, /import \{ SystemThemeSync \} from "@\/components\/SystemThemeSync"/);
  assert.match(layout, /<SystemThemeSync theme=\{theme\} \/>/);
});