import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";

register(new URL("./ts-extension-resolver.mjs", import.meta.url).href, import.meta.url);

const { identifiedSessionFromProfile } = await import("../lib/auth-store.ts");

const icsRouteSource = readFileSync(
  new URL("../app/calendar/ics/route.ts", import.meta.url),
  "utf8"
);
const calendarBridgeSource = readFileSync(
  new URL("../lib/calendar-bridge.ts", import.meta.url),
  "utf8"
);

test("identifiedSessionFromProfile preserves storeCc and proxyUrl", () => {
  const session = identifiedSessionFromProfile({
    steamId: "76561198000000001",
    displayName: "Feed Tester",
    avatar: "https://example.com/avatar.jpg",
    apiKey: "steam-key",
    storeCc: "ru",
    proxyUrl: "http://proxy.example:3128",
  });

  assert.deepEqual(session, {
    steamId: "76561198000000001",
    displayName: "Feed Tester",
    avatar: "https://example.com/avatar.jpg",
    apiKey: "steam-key",
    storeCc: "ru",
    proxyUrl: "http://proxy.example:3128",
  });
});

test("identifiedSessionFromProfile tolerates missing optional settings", () => {
  const session = identifiedSessionFromProfile({ steamId: "76561198000000002" });

  assert.equal(session.steamId, "76561198000000002");
  assert.equal(session.displayName, undefined);
  assert.equal(session.avatar, undefined);
  assert.equal(session.apiKey, undefined);
  assert.equal(session.storeCc, undefined);
  assert.equal(session.proxyUrl, undefined);
});

test("ics feed token session keeps user proxy and store settings", () => {
  assert.ok(icsRouteSource.includes("identifiedSessionFromProfile(data)"));
  assert.ok(!icsRouteSource.includes("displayName: data.displayName"));
});

test("calendar bridge builds feed sessions through the shared helper", () => {
  assert.ok(calendarBridgeSource.includes("identifiedSessionFromProfile(profile)"));
  assert.ok(!calendarBridgeSource.includes("function sessionFromProfile"));
});