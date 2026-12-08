import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createHash } from "node:crypto";
import { createKeyMatcher, hashKey, parseIngestKeysEnv } from "../lib/keys.mjs";

describe("ingest keys", () => {
  it("parses comma and space separated keys", () => {
    assert.deepEqual(parseIngestKeysEnv("a,b c\td\n"), ["a", "b", "c", "d"]);
  });

  it("returns an empty list for blank input", () => {
    assert.deepEqual(parseIngestKeysEnv(""), []);
    assert.deepEqual(parseIngestKeysEnv(undefined), []);
    assert.deepEqual(parseIngestKeysEnv("  ,  "), []);
  });

  it("hashes keys with sha256", () => {
    assert.equal(hashKey("secret"), createHash("sha256").update("secret").digest("hex"));
  });

  it("matches configured keys and rejects everything else", () => {
    const matcher = createKeyMatcher("key-one, key-two");
    assert.equal(matcher.keyCount, 2);
    assert.equal(matcher.matches("key-one"), true);
    assert.equal(matcher.matches("key-two"), true);
    assert.equal(matcher.matches("key-three"), false);
    assert.equal(matcher.matches(""), false);
    assert.equal(matcher.matches(undefined), false);
    assert.equal(matcher.matches(null), false);
    assert.equal(matcher.matches(42), false);
    assert.equal(matcher.matches("x".repeat(257)), false);
  });

  it("deduplicates repeated hashes but keeps the raw key count", () => {
    const matcher = createKeyMatcher("same,same");
    assert.equal(matcher.keyCount, 2);
    assert.equal(matcher.matches("same"), true);
  });

  it("rejects all ingests when no keys are configured", () => {
    const matcher = createKeyMatcher("");
    assert.equal(matcher.keyCount, 0);
    assert.equal(matcher.matches("anything"), false);
  });
});