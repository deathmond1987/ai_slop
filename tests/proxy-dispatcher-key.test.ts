import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register(new URL("./ts-extension-resolver.mjs", import.meta.url).href, import.meta.url);

const { dispatcherCacheKey } = await import("../lib/proxy.ts");

test("dispatcherCacheKey never contains plaintext credentials", () => {
  const key = dispatcherCacheKey({
    scheme: "http",
    hostname: "proxy1.example",
    port: 3128,
    username: "user1",
    password: "pass1",
  });
  assert.ok(!key.includes("user1"));
  assert.ok(!key.includes("pass1"));
  assert.ok(!key.includes("proxy1.example"));
});

test("dispatcherCacheKey is stable and separates different credentials", () => {
  const base = { scheme: "http" as const, hostname: "proxy1.example", port: 3128 };
  const key1 = dispatcherCacheKey({ ...base, username: "user1", password: "pass1" });
  const key2 = dispatcherCacheKey({ ...base, username: "user2", password: "pass2" });
  assert.notEqual(key1, key2);
  assert.equal(key1, dispatcherCacheKey({ ...base, username: "user1", password: "pass1" }));
});

test("dispatcherCacheKey separates different hosts and schemes", () => {
  const httpKey = dispatcherCacheKey({ scheme: "http", hostname: "proxy1.example", port: 3128 });
  const httpsKey = dispatcherCacheKey({ scheme: "https", hostname: "proxy1.example", port: 3128 });
  const otherHostKey = dispatcherCacheKey({ scheme: "http", hostname: "proxy2.example", port: 3128 });
  assert.notEqual(httpKey, httpsKey);
  assert.notEqual(httpKey, otherHostKey);
});