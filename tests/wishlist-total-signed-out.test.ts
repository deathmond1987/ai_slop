import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register(new URL("./ts-extension-resolver.mjs", import.meta.url).href, import.meta.url);

const { __setSession } = await import("./session-stub.ts");
const { GET } = await import("../app/api/wishlist-total/route.ts");

test("L-02: GET /api/wishlist-total reports signed-out as 401 like sibling APIs", async () => {
  __setSession(null);
  try {
    const response = await GET(new Request("http://localhost/api/wishlist-total"));
    assert.equal(response.status, 401);
    const body = (await response.json()) as { ready: boolean; reason?: string };
    assert.equal(body.ready, false);
    assert.equal(body.reason, "signed_out");
  } finally {
    __setSession({ steamId: "76561198000000001" });
  }
});