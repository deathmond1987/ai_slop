import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const proxySource = readFileSync(new URL("../lib/proxy.ts", import.meta.url), "utf8");
const bridgeActionsSource = readFileSync(new URL("../app/actions/bridge.ts", import.meta.url), "utf8");

test("N-04: proxy ALS and dispatcher cache are shared across chunks via processSingleton", () => {
  assert.ok(
    proxySource.includes('processSingleton("proxy.context"'),
    "proxyContext must be created through processSingleton so duplicated server chunks share one AsyncLocalStorage"
  );
  assert.ok(
    proxySource.includes('processSingleton("proxy.dispatchers"'),
    "dispatcherCache must be created through processSingleton so duplicated server chunks share one LruMap"
  );
});

test("N-04: the in-flight deploy guard set is shared across chunks via processSingleton", () => {
  assert.ok(
    bridgeActionsSource.includes('processSingleton("bridge.activeDeploys"'),
    "activeDeploys must be created through processSingleton so duplicated server chunks share one Set"
  );
});