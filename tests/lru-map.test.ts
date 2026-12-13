import test from "node:test";
import assert from "node:assert/strict";
import { LruMap } from "../lib/lru-map.ts";

test("LruMap evicts the least recently used entry when the cap is exceeded", () => {
  const map = new LruMap<string, number>({ cap: 2 });
  map.set("a", 1);
  map.set("b", 2);
  map.get("a");
  map.set("c", 3);
  assert.equal(map.get("b"), undefined);
  assert.equal(map.get("a"), 1);
  assert.equal(map.get("c"), 3);
  assert.equal(map.size, 2);
});

test("LruMap calls onEvict exactly once with the evicted value", () => {
  const evicted: number[] = [];
  const map = new LruMap<string, number>({ cap: 1, onEvict: (value) => evicted.push(value) });
  map.set("a", 1);
  map.set("b", 2);
  map.set("c", 3);
  assert.deepEqual(evicted, [1, 2]);
  assert.equal(map.size, 1);
});

test("LruMap refreshes recency on get and on set of an existing key", () => {
  const map = new LruMap<string, number>({ cap: 2 });
  map.set("a", 1);
  map.set("b", 2);
  map.get("a");
  map.set("a", 10);
  map.set("c", 3);
  assert.equal(map.get("b"), undefined);
  assert.equal(map.get("a"), 10);
  assert.equal(map.get("c"), 3);
});

test("LruMap.delete does not trigger onEvict", () => {
  const evicted: number[] = [];
  const map = new LruMap<string, number>({ cap: 2, onEvict: (value) => evicted.push(value) });
  map.set("a", 1);
  map.set("b", 2);
  assert.equal(map.delete("a"), true);
  assert.equal(map.delete("missing"), false);
  assert.deepEqual(evicted, []);
  assert.equal(map.size, 1);
});

test("LruMap clamps the cap to at least one entry", () => {
  const map = new LruMap<string, number>({ cap: 0 });
  map.set("a", 1);
  map.set("b", 2);
  assert.equal(map.size, 1);
  assert.equal(map.get("b"), 2);
});

test("LruMap.clear empties the map without triggering onEvict", () => {
  const evicted: number[] = [];
  const map = new LruMap<string, number>({ cap: 2, onEvict: (value) => evicted.push(value) });
  map.set("a", 1);
  map.clear();
  assert.equal(map.size, 0);
  assert.deepEqual(evicted, []);
});