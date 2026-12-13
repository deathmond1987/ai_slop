import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";

test("M-06: the unauthenticated Steam webhook endpoint stays removed", () => {
  // /api/steam/webhook had no authentication and no callers (the remote bridge
  // only receives .ics ingests and never calls the app), so anonymous clients
  // could fan out Steam API calls on the site's quota with a caller-supplied
  // steamId/storeCc. It was removed instead. If a webhook is ever added back,
  // it must ship with authentication and this guard must be reconsidered.
  const routePath = new URL("../app/api/steam/webhook/route.ts", import.meta.url);
  assert.ok(!existsSync(routePath), "app/api/steam/webhook/route.ts must stay removed");
});