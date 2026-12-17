import test from "node:test";
import assert from "node:assert/strict";

const { compareVersions, isVersionOlder, parseVersion } = await import("../lib/version-compare.ts");

test("parseVersion accepts plain and v-prefixed semver", () => {
  assert.deepEqual(parseVersion("1.2.18"), { major: 1, minor: 2, patch: 18 });
  assert.deepEqual(parseVersion("v1.2.18"), { major: 1, minor: 2, patch: 18 });
  assert.deepEqual(parseVersion("1.3.0-beta.1"), { major: 1, minor: 3, patch: 0, prerelease: "beta.1" });
  assert.deepEqual(parseVersion("  2.0.0+build5  "), { major: 2, minor: 0, patch: 0 });
  assert.equal(parseVersion("dev"), undefined);
  assert.equal(parseVersion("latest"), undefined);
  assert.equal(parseVersion("1.2"), undefined);
  assert.equal(parseVersion(""), undefined);
  assert.equal(parseVersion(undefined), undefined);
  assert.equal(parseVersion(null), undefined);
});

test("compareVersions orders versions", () => {
  assert.equal(compareVersions("1.2.18", "1.2.18"), 0);
  assert.equal(compareVersions("v1.2.18", "1.2.18"), 0);
  assert.equal(compareVersions("1.2.17", "1.2.18"), -1);
  assert.equal(compareVersions("1.2.19", "1.2.18"), 1);
  assert.equal(compareVersions("1.3.0", "1.2.18"), 1);
  assert.equal(compareVersions("2.0.0", "1.9.9"), 1);
  assert.equal(compareVersions("1.2.18", "1.3.0-beta.1"), -1);
  assert.equal(compareVersions("1.2.18-beta.1", "1.2.18"), -1);
  assert.equal(compareVersions("1.2.18-beta.1", "1.2.18-beta.2"), -1);
  assert.equal(compareVersions("1.2.18-beta.2", "1.2.18-beta.10"), -1);
  assert.equal(compareVersions("latest", "1.2.18"), undefined);
  assert.equal(compareVersions("1.2.18", "dev"), undefined);
});

test("isVersionOlder only flags valid older versions", () => {
  assert.equal(isVersionOlder("1.2.17", "1.2.18"), true);
  assert.equal(isVersionOlder("1.2.18-beta.1", "1.2.18"), true);
  assert.equal(isVersionOlder("1.2.18", "1.2.18"), false);
  assert.equal(isVersionOlder("1.2.19", "1.2.18"), false);
  assert.equal(isVersionOlder(undefined, "1.2.18"), false);
  assert.equal(isVersionOlder("dev", "1.2.18"), false);
  assert.equal(isVersionOlder("1.2.18", "unknown"), false);
});