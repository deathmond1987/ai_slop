import test, { after } from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { register } from "node:module";
import type { NextRequest } from "next/server";

register(new URL("./ts-extension-resolver.mjs", import.meta.url).href, import.meta.url);

const tempDir = mkdtempSync(path.join(os.tmpdir(), "steam-calendar-settings-post-"));
process.env.DB_SQLITE_PATH = path.join(tempDir, "settings-post.sqlite");
process.env.AUTH_BASE_URL = "https://app.example";
delete process.env.COOKIE_SECURE;

const { NextRequest: NextRequestCtor } = await import("next/server");

after(() => {
  rmSync(tempDir, { recursive: true, force: true });
});

type RoutePost = (req: NextRequest) => Promise<Response>;

const routes: Record<string, RoutePost> = {
  "tz-offset": (await import("../app/auth/tz-offset/route.ts")).POST,
  lang: (await import("../app/auth/lang/route.ts")).POST,
  "calendar-bg": (await import("../app/auth/calendar-bg/route.ts")).POST,
  "card-scale": (await import("../app/auth/calendar-card-scale/route.ts")).POST,
  theme: (await import("../app/theme/route.ts")).POST,
};

test("N-13: settings routes answer 400 to non-form POSTs", async () => {
  for (const [name, post] of Object.entries(routes)) {
    const req = new NextRequestCtor("https://app.example/auth/settings-target", {
      method: "POST",
      headers: { "content-type": "text/plain", referer: "https://app.example/settings" },
      body: "garbage",
    });
    const res = await post(req);
    assert.equal(res.status, 400, `${name}: non-form POST must answer 400`);
  }
});

test("N-13: a rejected tzOffset redirects to the -failed target", async () => {
  const req = new NextRequestCtor("https://app.example/auth/tz-offset", {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      referer: "https://app.example/settings",
    },
    body: "tzOffset=abc",
  });
  const res = await routes["tz-offset"]!(req);
  assert.equal(res.status, 307);
  assert.match(res.headers.get("location") ?? "", /\/settings\?saved=tz-offset-failed/);
});

test("N-13: a rejected scale value redirects to the -failed target", async () => {
  const req = new NextRequestCtor("https://app.example/auth/calendar-card-scale", {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      referer: "https://app.example/settings",
    },
    body: "scale=abc",
  });
  const res = await routes["card-scale"]!(req);
  assert.equal(res.status, 307);
  assert.match(res.headers.get("location") ?? "", /\/settings\?saved=card-scale-failed/);
});

test("N-13: the settings page renders failed flashes for the new targets", () => {
  const source = readFileSync(new URL("../app/settings/page.tsx", import.meta.url), "utf8");
  assert.ok(source.includes('savedTarget === "tz-offset-failed"'));
  assert.ok(source.includes('savedTarget === "card-scale-failed"'));
});